import { ImageResponse } from "next/og";

export const alt = "RYDE — Campus rides, together";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ display: "flex", position: "relative", width: "100%", height: "100%", background: "#0b0b0b" }}>
      <div style={{ display: "flex", position: "absolute", top: 64, left: 68, flexDirection: "column" }}>
        <div style={{ display: "flex", color: "#ededed", fontFamily: "sans-serif", fontSize: 66, fontWeight: 700, letterSpacing: "-2px" }}>RYDE</div>
        <div style={{ display: "flex", marginTop: 12, color: "#c2d4ff", fontFamily: "sans-serif", fontSize: 27 }}>Campus rides, better together.</div>
      </div>
      <svg width="1200" height="210" viewBox="0 0 1200 210" style={{ position: "absolute", left: 0, bottom: 0 }}>
        <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="5">
          <path d="M-10 150H300L390 60H720L810 150H1210" stroke="#abc4ff" />
          <path d="M-10 185H480L570 95H930L1020 185H1210" stroke="#7adabb" />
          <path d="M300 150L360 210M720 60L780 0" stroke="#abc4ff" />
          <path d="M480 185L455 210M930 95L1025 0" stroke="#7adabb" />
        </g>
        <g fill="#0b0b0b" strokeWidth="4">
          <circle cx="215" cy="150" r="8" stroke="#abc4ff" />
          <circle cx="550" cy="60" r="8" stroke="#abc4ff" />
          <circle cx="990" cy="150" r="8" stroke="#abc4ff" />
          <circle cx="360" cy="185" r="8" stroke="#7adabb" />
          <circle cx="750" cy="95" r="8" stroke="#7adabb" />
          <circle cx="1100" cy="185" r="8" stroke="#7adabb" />
        </g>
      </svg>
    </div>,
    size,
  );
}
