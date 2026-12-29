using ACadSharp.Entities;
using CSMath;

namespace CadIo;

internal sealed partial class Editor
{
    private static double Dot(XYZ a, XYZ b) => a.X*b.X + a.Y*b.Y + a.Z*b.Z;
    private static double Length(XYZ v) => Math.Sqrt(Dot(v,v));

    private static bool Same(XYZ a, XYZ b) => Near(a.X,b.X) && Near(a.Y,b.Y) && Near(a.Z,b.Z);
    private static bool Angle(double a, double b) =>
        Near(Math.Sin(a), Math.Sin(b)) && Near(Math.Cos(a), Math.Cos(b));

    private static bool SamePoints(IEnumerable<XYZ> a, IEnumerable<XYZ> b)
    {
        using var left=a.GetEnumerator();
        using var right=b.GetEnumerator();
        while (left.MoveNext())
            if (!right.MoveNext() || !Same(left.Current,right.Current)) return false;
        return !right.MoveNext();
    }

    private static bool SameHatch(Hatch a, Hatch b)
    {
        var aa=a.Paths.SelectMany(p=>p.Edges).OfType<Hatch.BoundaryPath.Polyline>().ToArray();
        var bb=b.Paths.SelectMany(p=>p.Edges).OfType<Hatch.BoundaryPath.Polyline>().ToArray();
        return Near(a.Elevation,b.Elevation) && a.IsSolid==b.IsSolid &&
            a.Pattern.Name == b.Pattern.Name && aa.Length == 1 && bb.Length == 1 &&
            aa[0].IsClosed == bb[0].IsClosed && SamePoints(aa[0].Vertices,bb[0].Vertices);
    }

    private static void CheckGeometry(Entity before, Entity after)
    {
        bool ok = (before,after) switch
        {
            (Line a,Line b) => Same(a.StartPoint,b.StartPoint) && Same(a.EndPoint,b.EndPoint),
            (Point a,Point b) => Same(a.Location,b.Location),
            (Arc a,Arc b) => Same(a.Center,b.Center) && Near(a.Radius,b.Radius) &&
                Angle(a.StartAngle,b.StartAngle) && Angle(a.EndAngle,b.EndAngle),
            (Circle a,Circle b) => Same(a.Center,b.Center) && Near(a.Radius,b.Radius),
            (LwPolyline a,LwPolyline b) => a.IsClosed==b.IsClosed && Near(a.Elevation,b.Elevation) &&
                a.Vertices.Count==b.Vertices.Count && a.Vertices.Zip(b.Vertices).All(v =>
                    Near(v.First.Location.X,v.Second.Location.X) && Near(v.First.Location.Y,v.Second.Location.Y)),
            (Polyline3D a,Polyline3D b) => a.IsClosed==b.IsClosed &&
                SamePoints(a.Vertices.Select(v=>v.Location),b.Vertices.Select(v=>v.Location)),
            (Polyline2D a,Polyline2D b) => a.IsClosed==b.IsClosed && Near(a.Elevation,b.Elevation) &&
                SamePoints(a.Vertices.Select(v=>v.Location),b.Vertices.Select(v=>v.Location)),
            (Ellipse a,Ellipse b) => Same(a.Center,b.Center) && Same(a.MajorAxisEndPoint,b.MajorAxisEndPoint) &&
                Near(a.RadiusRatio,b.RadiusRatio),
            (Spline a,Spline b) => a.Degree==b.Degree && a.Knots.SequenceEqual(b.Knots) &&
                SamePoints(a.ControlPoints,b.ControlPoints),
            (Face3D a,Face3D b) => Same(a.FirstCorner,b.FirstCorner) && Same(a.SecondCorner,b.SecondCorner) &&
                Same(a.ThirdCorner,b.ThirdCorner) && Same(a.FourthCorner,b.FourthCorner),
            (Solid a,Solid b) => Same(a.FirstCorner,b.FirstCorner) && Same(a.SecondCorner,b.SecondCorner) &&
                Same(a.ThirdCorner,b.ThirdCorner) && Same(a.FourthCorner,b.FourthCorner),
            (Hatch a,Hatch b) => SameHatch(a,b),
            (TextEntity a,TextEntity b) => Same(a.InsertPoint,b.InsertPoint) && Angle(a.Rotation,b.Rotation) &&
                a.Value==b.Value && Near(a.Height,b.Height) && Near(a.WidthFactor,b.WidthFactor) &&
                a.HorizontalAlignment==b.HorizontalAlignment && a.VerticalAlignment==b.VerticalAlignment &&
                (a.VerticalAlignment==TextVerticalAlignmentType.Baseline || Same(a.AlignmentPoint,b.AlignmentPoint)),
            (MText a,MText b) => Same(a.InsertPoint,b.InsertPoint) && Same(a.AlignmentPoint,b.AlignmentPoint) &&
                a.Value==b.Value && Near(a.Height,b.Height) && a.AttachmentPoint==b.AttachmentPoint,
            (DimensionAligned a,DimensionAligned b) => Same(a.FirstPoint,b.FirstPoint) &&
                Same(a.SecondPoint,b.SecondPoint) && Same(a.DefinitionPoint,b.DefinitionPoint) &&
                Near(a.Measurement,b.Measurement),
            (Leader a,Leader b) => SamePoints(a.Vertices,b.Vertices),
            (Insert a,Insert b) => a.Block.Name==b.Block.Name && Same(a.InsertPoint,b.InsertPoint) &&
                Angle(a.Rotation,b.Rotation) && Near(a.XScale,b.XScale) && Near(a.YScale,b.YScale) &&
                Near(a.ZScale,b.ZScale) && a.Attributes.Count==b.Attributes.Count &&
                a.Attributes.All(v=>b.Attributes.Any(w=>v.Tag==w.Tag && v.Value==w.Value)),
            _ => false
        };
        if (!ok || before.Layer.Name!=after.Layer.Name)
            throw new CadError("CAD_VERIFY_FAILED", $"已编辑的 {before.GetType().Name} 图元 {before.Handle:X} 重开后不一致。");
    }
}
