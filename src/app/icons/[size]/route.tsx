import { ImageResponse } from "next/og";

const SIZES = new Set([96, 180, 192, 512]);

export async function GET(
  _request: Request,
  context: { params: Promise<{ size: string }> },
) {
  const { size: raw } = await context.params;
  const size = SIZES.has(Number(raw)) ? Number(raw) : 192;
  const u = size / 512;
  const bar = (left: number, top: number, width: number, height: number) => (
    <div
      style={{
        position: "absolute",
        left: left * u,
        top: top * u,
        width: width * u,
        height: height * u,
        background: "#ffffff",
      }}
    />
  );
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          position: "relative",
          background: "linear-gradient(135deg, #2fa866 0%, #14613a 100%)",
          borderRadius: 112 * u,
        }}
      >
        {bar(150, 128, 212, 58)}
        {bar(150, 128, 70, 256)}
        {bar(150, 228, 194, 56)}
        {bar(150, 326, 212, 58)}
        <div
          style={{
            position: "absolute",
            left: 332 * u,
            top: 60 * u,
            width: 120 * u,
            height: 120 * u,
            borderRadius: 60 * u,
            background: "#f39a2b",
            border: `${14 * u}px solid #ffffff`,
          }}
        />
      </div>
    ),
    {
      width: size,
      height: size,
      headers: { "cache-control": "public, max-age=604800, immutable" },
    },
  );
}
