using ACadSharp;
using ACadSharp.Blocks;
using ACadSharp.Entities;
using ACadSharp.IO;

namespace CadIo;

internal record DrawingSummary(
    string Version, int Units, int ModelCount, int LayerCount, int BlockCount, int LayoutCount,
    int TextStyleCount, int ExternalReferences, int XDataEntities, int ModelerObjects,
    long AcisBytes, int ProxyObjects, Dictionary<string,int> EntityTypes,
    int BinaryBodies, long AllAcisBytes);

// A successful read is not a fidelity guarantee. Record both changes due to
// the requested edits (source -> expected) and serializer drift (expected -> output).
internal sealed class Audit
{
    private readonly HashSet<string> warnings = [];
    public string Stage { get; set; } = "read";
    public Dictionary<string,int> Diagnostics { get; } = [];
    public List<string> Differences { get; } = [];

    public void Observe(object sender, NotificationEventArgs e)
    {
        if (e.NotificationType == NotificationType.None) return;
        string key = $"{Stage}/{e.NotificationType}";
        Diagnostics[key] = Diagnostics.GetValueOrDefault(key) + 1;
        // Do not include text, paths, layer names, or arbitrary embedded data.
        if (Environment.GetEnvironmentVariable("CAD_IO_DIAGNOSTICS") == "1" && Diagnostics[key] <= 4)
            Console.Error.WriteLine($"{key}: {e.Message}");
    }

    public void Warn(string warning) => warnings.Add(warning);

    public static DrawingSummary Snapshot(CadDocument doc)
    {
        int xdata = 0, modeler = 0, proxies = 0;
        long acis = 0;
        long allAcis = 0;
        int binaryBodies = 0;
        foreach (var geo in Bodies(doc))
        {
            allAcis += geo.AcisData?.LongLength ?? 0;
            if (geo.IsBinaryAcisData && geo.AcisData?.Length > 0) binaryBodies++;
        }
        var types = new Dictionary<string,int>();
        foreach (var e in doc.Entities)
        {
            if (e.ExtendedData.Any()) xdata++;
            if (e is ModelerGeometry geo)
            {
                modeler++;
                acis += geo.AcisData?.LongLength ?? 0;
            }
            if (e is ProxyEntity or UnknownEntity) proxies++;
            string type = e.GetType().Name;
            types[type] = types.GetValueOrDefault(type) + 1;
        }
        return new(doc.Header.Version.ToString(), (int)doc.Header.InsUnits, doc.Entities.Count,
            doc.Layers.Count, doc.BlockRecords.Count, doc.Layouts.Count(), doc.TextStyles.Count,
            doc.BlockRecords.Count(x => (x.Flags & (BlockTypeFlags.XRef | BlockTypeFlags.XRefOverlay)) != 0),
            xdata, modeler, acis, proxies, types, binaryBodies, allAcis);
    }

    private static IEnumerable<ModelerGeometry> Bodies(CadDocument doc) =>
        doc.BlockRecords.SelectMany(block => block.Entities).OfType<ModelerGeometry>();

    public void Compare(DrawingSummary expected, DrawingSummary actual)
    {
        void Check<T>(string key, T before, T after)
        {
            if (!Equals(before, after)) Differences.Add($"{key}: {before} → {after}");
        }
        Check("文件版本", expected.Version, actual.Version);
        Check("单位", expected.Units, actual.Units);
        Check("模型实体", expected.ModelCount, actual.ModelCount);
        Check("图层", expected.LayerCount, actual.LayerCount);
        Check("图块", expected.BlockCount, actual.BlockCount);
        Check("布局", expected.LayoutCount, actual.LayoutCount);
        Check("文字样式", expected.TextStyleCount, actual.TextStyleCount);
        Check("外部参照", expected.ExternalReferences, actual.ExternalReferences);
        Check("带扩展数据的实体", expected.XDataEntities, actual.XDataEntities);
        Check("实体内核对象", expected.ModelerObjects, actual.ModelerObjects);
        Check("ACIS 数据长度", expected.AcisBytes, actual.AcisBytes);
        Check("全部空间及块内 ACIS 字节数", expected.AllAcisBytes, actual.AllAcisBytes);
        Check("二进制 ACIS 对象", expected.BinaryBodies, actual.BinaryBodies);
        Check("代理对象", expected.ProxyObjects, actual.ProxyObjects);
        foreach (var type in expected.EntityTypes.Keys.Union(actual.EntityTypes.Keys))
            Check(type, expected.EntityTypes.GetValueOrDefault(type), actual.EntityTypes.GetValueOrDefault(type));

        if (expected.XDataEntities > 0) Warn("扩展数据与透明度等属性在不同读取器中可能存在差异，请在原应用中复核。");
        if (expected.ModelerObjects > 0 || expected.BinaryBodies > 0) Warn("三维实体需在支持 ACIS 的 CAD 中另行核验。");
        if (expected.ExternalReferences > 0) Warn("副本不内嵌外部参照文件，请保留原参照路径。");
    }

    // The native parser may interpret encoded values differently from another CAD
    // product. This only compares the values decoded by this reader, never raw bytes.
    private static bool SameExtendedData(Entity a, Entity b)
    {
        if (!a.ExtendedData.Any()) return !b.ExtendedData.Any();
        if (a.ExtendedData.Count() != b.ExtendedData.Count()) return false;
        foreach (var pair in a.ExtendedData)
        {
            var other = b.ExtendedData.FirstOrDefault(kv => kv.Key.Name == pair.Key.Name).Value;
            if (other == null || pair.Value.Records.Count != other.Records.Count) return false;
            for (int i = 0; i < pair.Value.Records.Count; i++)
            {
                var left = pair.Value.Records[i];
                var right = other.Records[i];
                if (left.Code != right.Code) return false;
                if (left.RawValue is byte[] x && right.RawValue is byte[] y)
                {
                    if (!x.AsSpan().SequenceEqual(y)) return false;
                }
                else if (!Equals(left.RawValue, right.RawValue)) return false;
            }
        }
        return true;
    }

    public object CompareModel(CadDocument expected, CadDocument reopened)
    {
        int matches=0, missing=0, layer=0, xdata=0, acis=0, appearance=0, bookColor=0, text=0;
        foreach (var a in expected.Entities)
        {
            if (reopened.GetCadObject(a.Handle) is not Entity b ||
                b.Owner != reopened.ModelSpace || a.GetType()!=b.GetType())
            {
                missing++;
                continue;
            }
            matches++;
            if (a.Layer.Name != b.Layer.Name) layer++;
            if (!SameExtendedData(a,b)) xdata++;
            // A DXF may store a resolved RGB value instead of a color-book link.
            // Preserve the distinction rather than silently treating these as equal.
            var ca=a.BookColor?.Color ?? a.Color;
            var cb=b.BookColor?.Color ?? b.Color;
            if (a.BookColor?.Name != b.BookColor?.Name) bookColor++;
            if (ca.Index!=cb.Index || ca.TrueColor!=cb.TrueColor ||
                a.Transparency.Value!=b.Transparency.Value || a.LineWeight!=b.LineWeight ||
                !string.Equals(a.LineType.Name,b.LineType.Name,StringComparison.OrdinalIgnoreCase))
                appearance++;
            if ((a is TextEntity at && b is TextEntity bt && at.Value!=bt.Value) ||
                (a is MText am && b is MText bm && am.Value!=bm.Value)) text++;
        }
        foreach (var original in Bodies(expected))
            if (reopened.GetCadObject(original.Handle) is not ModelerGeometry actual ||
                actual.GetType() != original.GetType() ||
                !original.AcisData.AsSpan().SequenceEqual(actual.AcisData))
                acis++;
        void Diff(string what, int n)
        {
            if (n>0) Differences.Add($"{what}：{n} 项");
        }
        Diff("未匹配的模型句柄",missing);
        Diff("图层分配差异",layer);
        Diff("扩展数据差异",xdata);
        Diff("ACIS 内容差异",acis);
        Diff("外观属性差异",appearance);
        Diff("色卡关联差异",bookColor);
        Diff("文字内容差异",text);
        return new
        {
            reader = "ACadSharp", matchedModelHandles = matches, unmatchedModelHandles = missing,
            layerDifferences = layer, xDataDifferences = xdata, acisDifferences = acis,
            appearanceDifferences = appearance, colorBookDifferences = bookColor, textDifferences = text
        };
    }

    public string[] Warnings()
    {
        if (Diagnostics.Count > 0)
            Warn($"读写器报告 {Diagnostics.Values.Sum()} 项诊断，代理对象或关联信息可能发生变化。");
        if (Differences.Count > 0)
            Warn("重开检查发现差异：" + string.Join("，", Differences.Take(5)) + "。");
        Warn("仅导出副本。重开检查无法证明无损，请保留原图并复核关键内容。");
        return warnings.ToArray();
    }
}
