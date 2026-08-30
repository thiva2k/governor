import { ImageResponse } from "next/og";

export const size = {
  width: 32,
  height: 32,
};

export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          alignItems: "center",
          background: "#000000",
          display: "flex",
          height: "100%",
          justifyContent: "center",
          padding: 4,
          width: "100%",
        }}
      >
        <div style={{ alignItems: "center", border: "1px solid #ffffff", color: "#ffffff", display: "flex", fontSize: 16, fontWeight: 700, height: "100%", justifyContent: "space-between", padding: "0 4px", width: "100%" }}>
          <span>G</span>
          <span style={{ display: "flex", flexDirection: "column", gap: 3, width: 7 }}>
            <i style={{ borderTop: "1px solid #ffffff", width: "100%" }} />
            <i style={{ borderTop: "1px solid #ffffff", width: "100%" }} />
            <i style={{ borderTop: "1px solid #ffffff", width: "100%" }} />
          </span>
        </div>
      </div>
    ),
    size,
  );
}
