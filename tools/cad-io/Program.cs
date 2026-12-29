using ACadSharp;
using ACadSharp.IO;
using ACadSharp.Tables;
using ACadSharp.Types.Units;
using CSMath;
using System.Buffers.Binary;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace CadIo;

// One isolated process per request. Neither the protocol nor the CAD document
// grants a file path. Keep all IO on stdin/stdout to prevent accidental overwrite.
internal static class Program
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        NumberHandling = JsonNumberHandling.Strict,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow
    };

    public static int Main()
    {
        using var output = Console.OpenStandardOutput();
        Console.SetOut(TextWriter.Null);
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        try
        {
            using var input = Console.OpenStandardInput();
            Span<byte> prefix = stackalloc byte[4];
            input.ReadExactly(prefix);
            int length = BinaryPrimitives.ReadInt32LittleEndian(prefix);
            if (length <= 0 || length > 64 * 1024 * 1024)
                throw new CadError("CAD_SIZE_LIMIT", "编辑数据长度无效。");

            var header = new byte[length];
            input.ReadExactly(header);
            var request = JsonSerializer.Deserialize<Request>(header, Json);
            if (request?.Delta is not { Upserts: not null, Removed: not null } ||
                request.Format is not ("dwg" or "dxf") ||
                request.ByteLength is < 0 or > 256 * 1024 * 1024)
                throw new CadError("INVALID_CAD_REQUEST", "编辑数据或图纸参数无效。");

            var source = new byte[request.ByteLength];
            input.ReadExactly(source);
            var result = Export(source, request);
            Reply(output, new { byteLength = result.File.Length, result.Warnings, result.Report });
            result.File.WriteTo(output);
            return 0;
        }
        catch (Exception ex)
        {
            var reason = ex switch
            {
                CadError e => e,
                JsonException => new CadError("INVALID_CAD_REQUEST", "操作数据格式无效。"),
                _ => new CadError("CAD_WRITER_FAILED", "无法生成可重新打开的副本，原始图纸未被修改。")
            };
            if (Environment.GetEnvironmentVariable("CAD_IO_DIAGNOSTICS") == "1")
                Console.Error.WriteLine(ex);
            Reply(output, new { error = reason.Code, message = reason.Message });
            return 1;
        }
    }

    private static void Reply(Stream output, object response)
    {
        byte[] json = JsonSerializer.SerializeToUtf8Bytes(response, Json);
        Span<byte> prefix = stackalloc byte[4];
        BinaryPrimitives.WriteInt32LittleEndian(prefix, json.Length);
        output.Write(prefix);
        output.Write(json);
    }

    private static (MemoryStream File, string[] Warnings, object Report) Export(byte[] bytes, Request request)
    {
        var audit = new Audit();
        bool blank = bytes.Length == 0;
        bool dwg = !blank && bytes.AsSpan().StartsWith("AC10"u8);
        using var input = new MemoryStream(bytes, writable: false);
        var doc = blank ? Blank() : Read(input, dwg, audit, "read");
        var source = Audit.Snapshot(doc);
        var editor = new Editor(doc, audit);
        editor.Apply(request.Delta);
        // Binary SAT/SAB bodies cannot be carried by an old DXF entity stream.
        // ACDSDATA in the newer DXF stores model and block bodies by handle.
        if (request.Format == "dxf" && doc.Header.Version < ACadVersion.AC1027 && source.BinaryBodies > 0)
        {
            doc.Header.Version = ACadVersion.AC1032;
            audit.Warn("为保留三维实体和图块中的二进制 ACIS 数据，DXF 副本已升级为 AC1032。");
        }
        if (doc.Header.Version < ACadVersion.AC1018 &&
            (request.Delta.Upserts.Any(e => e.Color != null) || request.Delta.Layers?.Length > 0))
        {
            doc.Header.Version = ACadVersion.AC1032;
            audit.Warn("为保留图层或图元的真彩色，副本已升级为 AC1032。");
        }
        if (doc.Header.Version < ACadVersion.AC1021 &&
            (request.Delta.Upserts.Any(e => HasUnicode(e.Text) || HasUnicode(e.Layer) ||
                e.Attributes?.Values.Any(HasUnicode) == true) ||
             request.Delta.Layers?.Any(e => HasUnicode(e.Name)) == true))
        {
            doc.Header.Version = ACadVersion.AC1032;
            audit.Warn("为保留 Unicode 文字，副本已升级为 AC1032。");
        }
        var expected = Audit.Snapshot(doc);
        var output = new MemoryStream();
        audit.Stage = "write";
        if (request.Format == "dwg")
            DwgWriter.Write(output, doc, Configure(new DwgWriterConfiguration()), audit.Observe);
        else
            DxfWriter.Write(output, doc, false, Configure(new DxfWriterConfiguration()), audit.Observe);
        // ACadSharp can dispose even a stream configured with CloseStream=false.
        // TryGetBuffer is valid after disposal. Do not duplicate a large file.
        if (!output.TryGetBuffer(out var segment) || segment.Array == null || segment.Count == 0)
            throw new CadError("CAD_WRITER_FAILED", "没有生成可用副本。");
        using var check = new MemoryStream(segment.Array, segment.Offset, segment.Count, false);
        var reopened = Read(check, request.Format == "dwg", audit, "reopen");
        var actual = Audit.Snapshot(reopened);
        audit.Compare(expected, actual);
        editor.Verify(reopened);
        var verification = audit.CompareModel(doc, reopened);
        var file = new MemoryStream(segment.Array, segment.Offset, segment.Count, false);
        return (file, audit.Warnings(), new
        {
            writer = "ACadSharp 3.8.67", format = request.Format,
            sourceFormat = blank ? "new" : dwg ? "dwg" : "dxf",
            source, expected, output = actual, verification,
            applied = editor.Applied, diagnostics = audit.Diagnostics,
            differences = audit.Differences,
            reopened = true, lossless = false,
            limitations = new[] { "copy_only", "non_graphical_objects_not_certified", "external_references_not_loaded" }
        });
    }

    private static bool HasUnicode(string? s) => s?.Any(c => c > 127) == true;

    private static T Configure<T>(T config) where T : CadWriterConfiguration
    {
        config.CloseStream = false;
        config.WriteShapes = true;
        config.WriteDynamicBlockData = true;
        config.WriteACISData = true;
        config.WriteXRecords = true;
        config.WriteXData = true;
        return config;
    }

    private static CadDocument Read(Stream stream, bool dwg, Audit audit, string stage)
    {
        audit.Stage = stage;
        try
        {
            // The pinned 3.8.67 reader defaults to ignoring proxy graphics.
#pragma warning disable CS0618
            if (dwg)
                return DwgReader.Read(stream, new DwgReaderConfiguration
                {
                    IgnoreProxyGraphics = false, KeepUnknownEntities = true, KeepUnknownNonGraphicalObjects = true
                }, audit.Observe);
            return DxfReader.Read(stream, new DxfReaderConfiguration
            {
                IgnoreProxyGraphics = false, KeepUnknownEntities = true, KeepUnknownNonGraphicalObjects = true
            }, audit.Observe);
#pragma warning restore CS0618
        }
        catch (Exception e)
        {
            throw new CadError("CAD_READ_FAILED", stage == "read" ?
                "原始文件无法完整读取，请使用有效的 DWG 或 DXF。" : "生成的副本未通过重开检查。", e);
        }
    }

    private static CadDocument Blank()
    {
        var doc = new CadDocument(ACadVersion.AC1015);
        doc.Header.InsUnits = UnitsType.Millimeters;
        doc.Header.ModelSpaceExtMin = XYZ.Zero;
        doc.Header.ModelSpaceExtMax = new XYZ(420, 297, 0);
        doc.Header.ModelSpaceLimitsMin = XY.Zero;
        doc.Header.ModelSpaceLimitsMax = new XY(420, 297);
        doc.TextStyles["Standard"].Filename = "arial.ttf";
        doc.DimensionStyles["Standard"].TextHeight = 2.5;
        doc.DimensionStyles["Standard"].ArrowSize = 2.5;
        foreach (var style in new[] { "DASHED", "CENTER", "HIDDEN" }) Editor.EnsureLineType(doc, style);
        return doc;
    }
}

internal sealed class CadError(string code, string message, Exception? inner = null) : Exception(message, inner)
{
    public string Code => code;
}

internal record Request(int ByteLength, string Format, Modification Delta);
internal record Modification(Item[] Upserts, string[] Removed, LayerEdit[]? Layers);
internal record Item(string Id, string Type, Coordinate[] Points, string Layer, string? Handle, bool? Closed,
    double? Radius, double? Rotation, string? Text, double? Height, string? Color, string? LineType,
    double? LineWeight, string? Block, Dictionary<string,string>? Attributes, double? Scale, string? Pattern,
    string? Layout, string? SourceType, double[]? Bounds, bool? ReadOnly,
    double? TextWidthFactor, int? TextAttachment);
internal record LayerEdit(string Name, string Color, bool Visible, bool Locked, bool Frozen, string? LineType, double? LineWeight);
internal record Coordinate([property:JsonRequired] double X, [property:JsonRequired] double Y, double? Z)
{
    public XYZ Vector => new(X, Y, Z ?? 0);
}
