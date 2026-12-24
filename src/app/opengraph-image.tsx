import { ImageResponse } from "next/og";

export const alt = "HopAlong — Your ride, shared";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ display: "flex", position: "relative", width: "100%", height: "100%", background: "#080b19", color: "#f4f6ff", padding: "64px 68px", flexDirection: "column", overflow: "hidden" }}>
      <div style={{ display: "flex", justifyContent: "space-between", width: "100%", color: "#c2d4ff", fontSize: 25 }}><span>HOPALONG</span><span>YOUR RIDE, SHARED.</span></div>
      <div style={{ display: "flex", fontSize: 72, fontWeight: 700, letterSpacing: "-3px", lineHeight: 1.1, marginTop: 80, maxWidth: 710 }}>Campus rides, better together.</div>
      <div style={{ display: "flex", color: "#c2d4ff", fontSize: 27, marginTop: 24 }}>Find a cab share to or from BITS Hyderabad.</div>
      <svg width="1200" height="210" viewBox="0 0 1200 210" style={{ position: "absolute", left: 0, bottom: 0 }}><path d="M-20 170 C220 170 200 50 470 65 S780 180 1020 75 S1160 30 1230 30" fill="none" stroke="#9cbbe5" strokeWidth="4" strokeDasharray="10 13"/><circle cx="190" cy="135" r="12" fill="#080b19" stroke="#f4f6ff" strokeWidth="5"/><circle cx="603" cy="102" r="12" fill="#080b19" stroke="#f4f6ff" strokeWidth="5"/><circle cx="1020" cy="75" r="14" fill="#9cbbe5"/></svg>
    </div>, size
  );
}
