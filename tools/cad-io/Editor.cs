using ACadSharp;
using ACadSharp.Blocks;
using ACadSharp.Entities;
using ACadSharp.Tables;
using CSMath;
using System.Globalization;

namespace CadIo;

// Modify the original database objects in place wherever possible. Replacing an
// existing object would discard its handle, reactors, XData, or block identity.
internal sealed partial class Editor(CadDocument doc, Audit audit)
{
    private readonly Dictionary<ulong,(string Id, string Type)> changed = [];
    private readonly HashSet<ulong> removed = [];
    private readonly HashSet<string> layers = new(StringComparer.OrdinalIgnoreCase);
    private int created;

    public object Applied => new
    {
        created, modified = changed.Count - created, removed = removed.Count, layerChanges = layers.Count,
        handles = changed.Take(128).Select(p => new { id = p.Value.Id, handle = p.Key.ToString("X") }).ToList(),
        handlesTruncated = changed.Count > 128
    };

    private static CadError Bad(string message) => new("INVALID_CAD_EDIT", message);
    private static CadError Unsupported(string message) => new("UNSUPPORTED_CAD_EDIT", message);
    private static bool Near(double x, double y) => Math.Abs(x - y) <= 1e-8;
    private static bool Planar(XYZ[] points) => points.All(p => Near(p.Z, points[0].Z));
    private static bool StandardNormal(XYZ n) => Near(n.X,0) && Near(n.Y,0) && (Near(n.Z,1) || Near(n.Z,0));
    private static double Rad(double degrees) => degrees * Math.PI / 180;
    private static double Positive(double? value) => value is > 0 and < 1e15 ? value.Value : throw Bad("尺寸应为正数。");
    private static bool ValidPoint(XYZ p) => Math.Abs(p.X) < 1e15 && Math.Abs(p.Y) < 1e15 && Math.Abs(p.Z) < 1e15;

    private static ulong ParseHandle(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Length > 16 ||
            !ulong.TryParse(id, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out ulong h) || h == 0)
            throw Bad("源对象句柄无效。");
        return h;
    }

    private Entity Original(ulong h)
    {
        if (doc.GetCadObject(h) is not Entity entity || entity.Owner != doc.ModelSpace)
            throw new CadError("SOURCE_HANDLE_MISMATCH", $"模型空间中找不到原始图元 {h:X}。");
        return entity;
    }

    public void Apply(Modification delta)
    {
        bool newDrawing = doc.Entities.Count == 0;
        if (delta.Upserts.Length + delta.Removed.Length > 100000)
            throw Bad("本次导出的修改数量过大。");
        foreach (var layer in delta.Layers ?? []) ApplyLayer(layer);
        foreach (string name in delta.Removed)
        {
            ulong h = ParseHandle(name);
            if (!removed.Add(h)) throw Bad("删除操作含重复句柄。");
            var original = Original(h);
            if (original is Viewport or UnknownEntity or ProxyEntity or ModelerGeometry)
                throw Unsupported($"该原始图元 {h:X} 需要在专业 CAD 中删除。");
            doc.Entities.Remove(original);
        }
        foreach (var item in delta.Upserts)
        {
            if (item == null || string.IsNullOrEmpty(item.Id) || item.Id.Length > 256 ||
                item.Points is not {Length: > 0 and <= 100000} ||
                item.Points.Any(p => p == null || !ValidPoint(p.Vector)))
                throw Bad("图元 ID 或坐标无效。");
            if (item.ReadOnly == true) throw Unsupported("不能修改只读图元。");
            if (item.Layout != null && !string.Equals(item.Layout,"Model",StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(item.Layout,BlockRecord.ModelSpaceName,StringComparison.OrdinalIgnoreCase))
                throw Unsupported("目前仅向模型空间保存修改。");
            if (!doc.Layers.TryGetValue(item.Layer, out var layer))
                throw Bad("目标图层不存在。");
            Entity? original = null;
            if (item.Handle != null)
            {
                ulong handle = ParseHandle(item.Handle);
                if (removed.Contains(handle) || changed.ContainsKey(handle))
                    throw Bad("同一个句柄存在多项冲突修改。");
                original = Original(handle);
            }
            var entity = Geometry(item, original, item.Points.Select(p => p.Vector).ToArray());
            entity.Layer = layer;
            if (item.Color != null) entity.Color = ParseColor(item.Color);
            if (!string.IsNullOrWhiteSpace(item.LineType)) entity.LineType = EnsureLineType(doc, item.LineType);
            if (item.LineWeight is double weight) entity.LineWeight = Weight(weight);
            if (original == null)
            {
                doc.Entities.Add(entity);
                created++;
            }
            if (entity is DimensionAligned dimension) BuildDimensionBlock(dimension);
            changed.Add(entity.Handle,(item.Id,entity.GetType().Name));
        }
        FrameModel(delta.Upserts, newDrawing);
    }

    private void FrameModel(Item[] edits, bool newDrawing)
    {
        // Save a usable initial view even when the only geometry is a surveyed
        // feature far from the blank template's origin. Keep an existing drawing's
        // camera, expanding (but not shrinking) its known extents.
        if (!newDrawing && edits.Length == 0) return;
        var min = newDrawing && edits.Length > 0
            ? new XYZ(double.MaxValue,double.MaxValue,double.MaxValue) : doc.Header.ModelSpaceExtMin;
        var max = newDrawing && edits.Length > 0
            ? new XYZ(double.MinValue,double.MinValue,double.MinValue) : doc.Header.ModelSpaceExtMax;
        void Include(XYZ p)
        {
            if (!ValidPoint(p)) return;
            min = new XYZ(Math.Min(min.X,p.X),Math.Min(min.Y,p.Y),Math.Min(min.Z,p.Z));
            max = new XYZ(Math.Max(max.X,p.X),Math.Max(max.Y,p.Y),Math.Max(max.Z,p.Z));
        }
        foreach (var item in edits)
            foreach (var point in item.Points) Include(point.Vector);
        foreach (var h in changed.Keys)
        {
            var e=(Entity)doc.GetCadObject(h);
            if (e is Circle circle)
            {
                var r=new XYZ(circle.Radius,circle.Radius,0);
                Include(circle.Center-r);
                Include(circle.Center+r);
            }
            else if (e is Ellipse ellipse)
            {
                var a=ellipse.MajorAxisEndPoint;
                var b=ellipse.MinorAxisEndPoint;
                var r=new XYZ(Math.Sqrt(a.X*a.X+b.X*b.X),Math.Sqrt(a.Y*a.Y+b.Y*b.Y),0);
                Include(ellipse.Center-r);
                Include(ellipse.Center+r);
            }
            else if (e is TextEntity text)
            {
                double size=text.Height*Math.Max(1,text.Value.Length*text.WidthFactor);
                var r=new XYZ(size,size,0);
                Include(text.InsertPoint-r);
                Include(text.InsertPoint+r);
            }
        }
        if (!ValidPoint(min) || !ValidPoint(max) || min.X>max.X || min.Y>max.Y || min.Z>max.Z) return;
        doc.Header.ModelSpaceExtMin=min;
        doc.Header.ModelSpaceExtMax=max;
        if (!newDrawing) return;
        foreach (var viewport in doc.VPorts.Where(v=>v.Name.Equals("*Active",StringComparison.OrdinalIgnoreCase)))
        {
            viewport.Center=new XY((min.X+max.X)*.5,(min.Y+max.Y)*.5);
            viewport.Target=XYZ.Zero;
            viewport.AspectRatio=420.0/297;
            viewport.ViewHeight=1.12*Math.Max(1,Math.Max(max.Y-min.Y,(max.X-min.X)/viewport.AspectRatio));
        }
    }

    private void ApplyLayer(LayerEdit edit)
    {
        if (edit == null || string.IsNullOrWhiteSpace(edit.Name) || edit.Name.Length > 255 ||
            edit.Name.IndexOfAny("<>/\\\":;?*|=,\r\n\0".ToCharArray()) >= 0 || !layers.Add(edit.Name))
            throw Bad("图层名称重复或无效。");
        if (!doc.Layers.TryGetValue(edit.Name, out var layer))
        {
            layer = new Layer(edit.Name);
            doc.Layers.Add(layer);
        }
        layer.IsOn = edit.Visible;
        layer.Flags = (layer.Flags & ~(LayerFlags.Frozen | LayerFlags.Locked)) |
            (edit.Frozen ? LayerFlags.Frozen : LayerFlags.None) |
            (edit.Locked ? LayerFlags.Locked : LayerFlags.None);
        layer.Color = ParseColor(edit.Color);
        if (edit.LineType != null) layer.LineType = EnsureLineType(doc, edit.LineType);
        if (edit.LineWeight != null) layer.LineWeight = Weight(edit.LineWeight.Value);
    }

    private static Color ParseColor(string value)
    {
        if (value?.Length != 7 || value[0] != '#' ||
            !int.TryParse(value.AsSpan(1),NumberStyles.AllowHexSpecifier,CultureInfo.InvariantCulture,out var rgb))
            throw Bad("颜色必须为六位 RGB 值。");
        return new Color((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb);
    }

    private static LineWeightType Weight(double mm)
    {
        double raw = mm * 100;
        if (raw < 0 || raw > 211 || !Near(raw, Math.Round(raw)) ||
            !Enum.TryParse<LineWeightType>("W" + Math.Round(raw).ToString(CultureInfo.InvariantCulture),out var wt))
            throw Unsupported("线宽不属于 DWG 标准线宽，请选择 0、0.13、0.25、0.35、0.5 等标准毫米值。");
        return wt;
    }

    public static LineType EnsureLineType(CadDocument doc, string name)
    {
        if (doc.LineTypes.TryGetValue(name, out var lt)) return lt;
        double[] pattern = name.ToUpperInvariant() switch
        {
            "CENTER" => [12,-3,2,-3], "DASHED" => [6,-3], "HIDDEN" => [3,-1.5],
            "DOTTED" or "DOT" => [0,-2], "DASHDOT" => [6,-2,0,-2],
            _ => throw Unsupported("图纸中没有所选线型。")
        };
        lt = new LineType(name);
        foreach (double length in pattern) lt.AddSegment(new LineType.Segment { Length = length });
        doc.LineTypes.Add(lt);
        return lt;
    }

    public void Verify(CadDocument reopened)
    {
        foreach (var (h, item) in changed)
        {
            if (reopened.GetCadObject(h) is not Entity e || e.Owner != reopened.ModelSpace ||
                e.GetType().Name != item.Type)
                throw new CadError("CAD_VERIFY_FAILED", $"重开后未找到已编辑的 {item.Type} 图元 {h:X}。");
            CheckGeometry((Entity)doc.GetCadObject(h),e);
        }
        foreach (var h in removed)
            if (reopened.GetCadObject(h) is Entity e && e.Owner == reopened.ModelSpace)
                throw new CadError("CAD_VERIFY_FAILED", $"删除图元 {h:X} 未通过重开验证。");
        foreach (string name in layers)
        {
            if (!reopened.Layers.TryGetValue(name, out var layer))
                throw new CadError("CAD_VERIFY_FAILED", "图层未能正确写入。");
            var requested = doc.Layers[name];
            var flags = LayerFlags.Locked | LayerFlags.Frozen;
            if (layer.IsOn != requested.IsOn || (layer.Flags & flags) != (requested.Flags & flags))
                throw new CadError("CAD_VERIFY_FAILED", "图层状态未能正确写入。");
        }
    }
}
