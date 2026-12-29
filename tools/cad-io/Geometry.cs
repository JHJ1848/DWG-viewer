using ACadSharp;
using ACadSharp.Blocks;
using ACadSharp.Entities;
using ACadSharp.Tables;
using CSMath;
using System.Globalization;

namespace CadIo;

internal sealed partial class Editor
{
    private static T ExistingOrNew<T>(Entity? source) where T:Entity,new()
    {
        if (source == null) return new T();
        if (source.GetType() != typeof(T)) throw Unsupported("源图元类型发生变化，无法保持原始句柄。");
        return (T)source;
    }

    private Entity Geometry(Item item, Entity? source, XYZ[] p)
    {
        bool planar = Planar(p);
        switch (item.Type)
        {
            case "line" when p.Length == 2:
                var line = ExistingOrNew<Line>(source);
                Positive(Length(p[0]-p[1]));
                line.StartPoint = p[0];
                line.EndPoint = p[1];
                return line;
            case "point" when p.Length == 1:
                var point = ExistingOrNew<Point>(source);
                point.Location = p[0];
                return point;
            case "polyline" when p.Length >= (item.Closed == true ? 3 : 2):
                return Polyline(source, p, item.Closed == true, planar);
            case "circle" when p.Length == 1:
                var circle = ExistingOrNew<Circle>(source);
                if (!StandardNormal(circle.Normal)) throw Unsupported("暂不支持修改倾斜圆。");
                circle.Center = p[0];
                circle.Radius = Positive(item.Radius);
                return circle;
            case "arc" when p.Length == 3 && planar:
                return ThreePointArc(ExistingOrNew<Arc>(source), p);
            case "ellipse" when p.Length == 3 && planar:
                var ellipse = ExistingOrNew<Ellipse>(source);
                if (!StandardNormal(ellipse.Normal) || !ellipse.IsFullEllipse)
                    throw Unsupported("目前仅支持 XY 平面上的完整椭圆。");
                XYZ major = p[1] - p[0], other = p[2] - p[0];
                double a = Positive(Length(major));
                var unit = new XYZ(-major.Y/a,major.X/a,0);
                double b = Positive(Math.Abs(Dot(unit,other)));
                ellipse.Center = p[0];
                ellipse.MajorAxisEndPoint = a >= b ? major : unit * b;
                ellipse.RadiusRatio = Math.Min(a,b) / Math.Max(a,b);
                return ellipse;
            case "spline" when p.Length >= 2 && item.Closed != true:
                if (source != null) throw Unsupported("原样条的权重和节点不能由控制点替代。");
                var spline = new Spline { Degree = Math.Min(3,p.Length - 1) };
                spline.ControlPoints.AddRange(p);
                // Clamped uniform non-rational B-spline: n+p+1 knot entries.
                for (int k=0; k<=p.Length+spline.Degree; k++)
                    spline.Knots.Add(Math.Clamp(k - spline.Degree,0,p.Length - spline.Degree));
                return spline;
            case "hatch" when p.Length >= 3 && planar:
                if (source != null) throw Unsupported("原填充的岛和关联边界需要保留，暂不允许覆盖。");
                return PolygonHatch(item,p);
            case "dimension" when p.Length == 3 && planar:
                if (source != null) throw Unsupported("暂不重建原标注的关联块。");
                return AlignedDimension(item,p);
            case "text" when p.Length == 1:
                return Text(item,source,p[0]);
            case "leader" when p.Length >= 2:
                if (source != null) throw Unsupported("暂不重建原引线的注释关联。");
                var leader = new Leader { ArrowHeadEnabled=true, Vertices=p.ToList(),
                    TextHeight=Positive(item.Height ?? 2.5), CreationType=LeaderCreationType.CreatedWithoutAnnotation };
                if (!string.IsNullOrEmpty(item.Text))
                {
                    var label = Text(item,null,p[^1]);
                    label.Layer = doc.Layers[item.Layer];
                    if (item.Color != null) label.Color = ParseColor(item.Color);
                    doc.Entities.Add(label);
                    audit.Warn("引线与末端文字已分别写入，移动引线后需同步调整文字。");
                }
                return leader;
            case "insert" when p.Length == 1:
                return InsertBlock(item, source, p[0]);
            case "face" when p.Length is 3 or 4:
                var face = ExistingOrNew<Face3D>(source);
                face.FirstCorner = p[0];
                face.SecondCorner = p[1];
                face.ThirdCorner = p[2];
                face.FourthCorner = p[^1];
                return face;
            case "solid" when p.Length is 3 or 4 && planar:
                var solid = ExistingOrNew<Solid>(source);
                if (!StandardNormal(solid.Normal)) throw Unsupported("暂不支持修改倾斜实心面。");
                solid.FirstCorner = p[0];
                solid.SecondCorner = p[1];
                // DWG SOLID stores corners as a triangle strip, not perimeter order.
                solid.ThirdCorner = p[^1];
                solid.FourthCorner = p[2];
                return solid;
            default: throw Unsupported("不支持此图元、点数或平面方向。");
        }
    }

    private static Entity Polyline(Entity? source, XYZ[] p, bool closed, bool planar)
    {
        if (source is Polyline3D || !planar)
        {
            if (source == null) return new Polyline3D(p,closed);
            if (source is not Polyline3D poly || poly.Vertices.Count != p.Length)
                throw Unsupported("不能把平面多段线原位替换为三维多段线。");
            int index = 0;
            foreach (var vertex in poly.Vertices) vertex.Location = p[index++];
            poly.IsClosed = closed;
            return poly;
        }
        if (source is Polyline2D old)
        {
            if (!StandardNormal(old.Normal) || old.Vertices.Count != p.Length ||
                old.Vertices.Any(v => v.Bulge != 0 || v.StartWidth != 0 || v.EndWidth != 0))
                throw Unsupported("不支持修改带圆弧、宽度或复杂顶点的旧式多段线。");
            int index = 0;
            foreach (var vertex in old.Vertices)
            {
                var q=p[index++];
                vertex.Location = new XYZ(q.X,q.Y,0);
            }
            old.IsClosed = closed;
            old.Elevation = p[0].Z;
            return old;
        }
        var lw = ExistingOrNew<LwPolyline>(source);
        if (!StandardNormal(lw.Normal) || lw.Vertices.Any(v => v.Bulge != 0 || v.StartWidth != 0 || v.EndWidth != 0))
            throw Unsupported("不能用直线段覆盖有弧度或变宽的多段线。");
        if (lw.Vertices.Count == p.Length)
        {
            for (int i=0;i<p.Length;i++) lw.Vertices[i].Location = new XY(p[i].X,p[i].Y);
        }
        else
        {
            lw.Vertices.Clear();
            foreach (var q in p) lw.Vertices.Add(new LwPolyline.Vertex(q.X,q.Y));
        }
        lw.Elevation = p[0].Z;
        lw.IsClosed = closed;
        return lw;
    }

    private static Arc ThreePointArc(Arc arc, XYZ[] p)
    {
        if (!StandardNormal(arc.Normal)) throw Unsupported("暂不支持修改倾斜圆弧。");
        var a=p[0]; var b=p[1]-a; var c=p[2]-a;
        double cross=b.X*c.Y-b.Y*c.X;
        if (Math.Abs(cross) <= 1e-12) throw Bad("三点共线，无法构成圆弧。");
        double u=b.X*b.X+b.Y*b.Y, v=c.X*c.X+c.Y*c.Y;
        var center=a+new XYZ((u*c.Y-v*b.Y)/(2*cross),(v*b.X-u*c.X)/(2*cross),0);
        double Angle(XYZ q) => (Math.Atan2(q.Y-center.Y,q.X-center.X)+2*Math.PI)%(2*Math.PI);
        arc.Center=center;
        arc.Radius=Positive(Length(center-a));
        // The native positive-Z arc is CCW. Preserve the requested through-point.
        arc.StartAngle=Angle(cross>0?a:p[2]);
        arc.EndAngle=Angle(cross>0?p[2]:a);
        return arc;
    }

    private static Hatch PolygonHatch(Item item, XYZ[] p)
    {
        var hatch = new Hatch { Elevation = p[0].Z, PatternScale=1, IsAssociative = false };
        if (item.Pattern is null or "SOLID")
        {
            hatch.IsSolid = true;
            hatch.PatternType = HatchPatternType.SolidFill;
            hatch.Pattern = HatchPattern.Solid;
        }
        else if (item.Pattern == "ANSI31")
        {
            double step = Math.Max(0.001, Math.Max(p.Max(q=>q.X)-p.Min(q=>q.X),p.Max(q=>q.Y)-p.Min(q=>q.Y))/20);
            hatch.Pattern = new HatchPattern("ANSI31");
            hatch.Pattern.Lines.Add(new HatchPattern.Line
            {
                Angle=Math.PI/4, Offset = new XY(-step/Math.Sqrt(2),step/Math.Sqrt(2))
            });
            hatch.PatternType = HatchPatternType.PatternFill;
        }
        else throw Unsupported("仅支持 SOLID 和 ANSI31 填充。");
        var path = new Hatch.BoundaryPath { Flags=BoundaryPathFlags.External | BoundaryPathFlags.Polyline };
        // The third coordinate of a hatch polyline vertex is the bulge, not Z.
        path.Edges.Add(new Hatch.BoundaryPath.Polyline(p.Select(q=>new XYZ(q.X,q.Y,0)),true));
        hatch.Paths.Add(path);
        return hatch;
    }

    private static Entity Text(Item item, Entity? source, XYZ position)
    {
        if (string.IsNullOrWhiteSpace(item.Text) || item.Text.Contains('\0'))
            throw Bad("文字不能为空或包含空字符。");
        double rotation=Rad(item.Rotation??0);
        double height=Positive(item.Height??2.5);
        if (item.TextAttachment is < 1 or > 9 || item.TextWidthFactor is <= 0 or > 1e6)
            throw Bad("文字附着点或宽度比例无效。");
        bool multi = item.SourceType == "MTEXT" || (item.TextAttachment != null && item.TextWidthFactor == null &&
            item.SourceType != "TEXT") || item.Text.Length > 250 || item.Text.Contains('\n');
        if (source is MText || (source == null && multi))
        {
            var mtext=ExistingOrNew<MText>(source);
            if (item.TextAttachment is int attachment) mtext.AttachmentPoint=(AttachmentPointType)attachment;
            mtext.Value=item.Text.ReplaceLineEndings("\\P");
            mtext.InsertPoint=position;
            mtext.Height=height;
            mtext.AlignmentPoint=new XYZ(Math.Cos(rotation),Math.Sin(rotation),0);
            return mtext;
        }
        if (item.Text.Contains('\n') || item.Text.Length > 250)
            throw Unsupported("单行文字超长，请改用多行文字。");
        var text=ExistingOrNew<TextEntity>(source);
        if (!StandardNormal(text.Normal)) throw Unsupported("暂不支持修改倾斜文字。");
        if (item.TextWidthFactor is double width) text.WidthFactor=width;
        if (item.TextAttachment is int align)
        {
            var h=(TextHorizontalAlignment)((align-1)%3);
            var v=(TextVerticalAlignmentType)(3-(align-1)/3);
            if (source!=null && (text.HorizontalAlignment!=h || text.VerticalAlignment!=v))
                throw Unsupported("文字对齐方式与源图元不一致。");
            text.HorizontalAlignment=h;
            text.VerticalAlignment=v;
            text.InsertPoint=source==null ? position : text.InsertPoint+(position-text.AlignmentPoint);
            text.AlignmentPoint=position;
        }
        else
        {
            if (text.HorizontalAlignment!=TextHorizontalAlignment.Left || text.VerticalAlignment!=TextVerticalAlignmentType.Baseline)
                throw Unsupported("请携带原文字的对齐锚点。");
            text.InsertPoint=position;
        }
        text.Height=height;
        text.Rotation=rotation;
        text.Value=item.Text;
        return text;
    }

    private DimensionAligned AlignedDimension(Item item, XYZ[] p)
    {
        var direction=p[1]-p[0];
        var n=new XYZ(-direction.Y,direction.X,0) / Positive(Length(direction));
        double offset=Dot(p[2]-p[1],n);
        var dim=new DimensionAligned(p[0],p[1]) { Offset=offset };
        if (!string.IsNullOrEmpty(item.Text)) dim.Text=item.Text;
        if (item.Height is double h)
        {
            string name="DWGVIEWER_"+Positive(h).ToString("G10", CultureInfo.InvariantCulture);
            if (!doc.DimensionStyles.TryGetValue(name,out var style))
            {
                style=new DimensionStyle(name) { TextHeight=h, ArrowSize=h, DecimalPlaces=2 };
                doc.DimensionStyles.Add(style);
            }
            dim.Style=style;
        }
        return dim;
    }

    private static void BuildDimensionBlock(DimensionAligned dim)
    {
        // ACadSharp 3.8.67 builds the anonymous graphics block from an absolute
        // offset. Orient the temporary baseline toward the chosen side first.
        var a=dim.FirstPoint;
        var b=dim.SecondPoint;
        var mark=dim.DefinitionPoint;
        var axis=b-a;
        bool flip=Dot(mark-b,new XYZ(-axis.Y,axis.X,0)) < 0;
        if (flip)
        {
            dim.FirstPoint=b;
            dim.SecondPoint=a;
            dim.DefinitionPoint=a+(mark-b);
        }
        dim.UpdateBlock();
        var arrows=dim.Block.Entities.OfType<Solid>().ToArray();
        if (arrows.Length==2 && Same(arrows[0].FirstCorner,arrows[1].FirstCorner))
            arrows[1].ApplyTranslation(dim.SecondPoint-dim.FirstPoint);
        var direction=axis/Length(axis);
        if (direction.X<0) direction=-direction;
        foreach (var label in dim.Block.Entities.OfType<MText>())
            label.AlignmentPoint=direction;
        dim.FirstPoint=a;
        dim.SecondPoint=b;
        dim.DefinitionPoint=mark;
    }

    private Insert InsertBlock(Item item, Entity? source, XYZ position)
    {
        if (string.IsNullOrWhiteSpace(item.Block) || !doc.BlockRecords.TryGetValue(item.Block,out var block) ||
            block.Layout != null || block.IsDynamic || (block.Flags & (BlockTypeFlags.XRef | BlockTypeFlags.XRefOverlay)) != 0)
            throw Unsupported("需要源文件中现有的普通图块定义。");
        var insert = source switch
        {
            null => new Insert(block),
            Insert i when i.Block==block && !i.IsMultiple && StandardNormal(i.Normal) => i,
            _ => throw Unsupported("不能替换源图块定义或阵列。")
        };
        double scale=Positive(item.Scale??1);
        if (!Near(insert.XScale,insert.YScale) || !Near(insert.XScale,insert.ZScale) || insert.XScale<=0)
            throw Unsupported("暂不支持非均匀缩放或镜像图块。");
        // Preserve the positive uniform scale and rotation independently.
        // Generic decomposition can encode 90° as -90° and two negative scales.
        // Attribute insertion points are already in world coordinates.
        double target=Rad(item.Rotation??0);
        double factor=scale/insert.XScale;
        double rotation=target-insert.Rotation;
        XYZ Move(XYZ q)
        {
            var local=(q-insert.InsertPoint)*factor;
            return position+new XYZ(local.X*Math.Cos(rotation)-local.Y*Math.Sin(rotation),
                local.X*Math.Sin(rotation)+local.Y*Math.Cos(rotation),local.Z);
        }
        foreach(var att in insert.Attributes)
        {
            if (att.MText != null || !StandardNormal(att.Normal))
                throw Unsupported("图块包含多行或倾斜属性，需要在原 CAD 中编辑。");
            att.InsertPoint=Move(att.InsertPoint);
            if (att.HorizontalAlignment != TextHorizontalAlignment.Left || (int)att.VerticalAlignment!=0)
                att.AlignmentPoint=Move(att.AlignmentPoint);
            att.Height*=factor;
            att.Rotation+=rotation;
        }
        insert.InsertPoint=position;
        insert.Rotation=target;
        insert.XScale=insert.YScale=insert.ZScale=scale;
        if (item.Attributes != null)
            foreach (var pair in item.Attributes)
            {
                var attribute=insert.Attributes.FirstOrDefault(a=>string.Equals(a.Tag,pair.Key,StringComparison.OrdinalIgnoreCase));
                if (attribute == null) throw Bad("图块中没有对应属性标签。");
                attribute.Value=pair.Value;
            }
        return insert;
    }
}
