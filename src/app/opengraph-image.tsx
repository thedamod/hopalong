import { ImageResponse } from "next/og";

export const alt = "HopAlong — campus rides, better together";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ display: "flex", position: "relative", width: "100%", height: "100%", overflow: "hidden", background: "#0b0b0b", color: "#ededed", fontFamily: "sans-serif" }}>
      {/* The map and transit lines use the same dark surfaces and route colours as the app. */}
      <svg width="1200" height="630" viewBox="0 0 1200 630" style={{ position: "absolute", left: 0, top: 0 }}>
        <rect x="594" y="0" width="606" height="630" fill="#171a21" />
        <g fill="none" stroke="#252c38" strokeWidth="3">
          <path d="M590 95L1200 305M590 240L1200 450M620 0L870 630M790 0L1040 630M970 0L1200 575M590 490L1200 45M660 630L1200 235" />
          <path d="M590 175L1200 385M590 320L1200 530M710 0L960 630M880 0L1130 630" strokeWidth="1.5" />
        </g>
        <path d="M650 536L756 430L854 430L956 328L1150 328" fill="none" stroke="#abc4ff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M768 574L850 492L976 492L1060 408L1200 408" fill="none" stroke="#7adabb" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" />
        <g fill="#171a21" stroke="#abc4ff" strokeWidth="5"><circle cx="756" cy="430" r="10"/><circle cx="854" cy="430" r="10"/><circle cx="956" cy="328" r="10"/><circle cx="1150" cy="328" r="10"/></g>
        <g fill="#171a21" stroke="#7adabb" strokeWidth="5"><circle cx="850" cy="492" r="10"/><circle cx="976" cy="492" r="10"/><circle cx="1060" cy="408" r="10"/></g>
        {/* A recognisable front-facing metro train at a stop. */}
        <g transform="translate(1000 176)">
          <rect x="0" y="0" width="116" height="130" rx="24" fill="#202a3a" stroke="#abc4ff" strokeWidth="4"/>
          <rect x="14" y="17" width="88" height="52" rx="10" fill="#abc4ff"/>
          <path d="M58 18v50" stroke="#202a3a" strokeWidth="4"/>
          <rect x="35" y="80" width="46" height="6" rx="3" fill="#abc4ff"/>
          <circle cx="24" cy="103" r="5" fill="#ededed"/><circle cx="92" cy="103" r="5" fill="#ededed"/>
          <path d="M24 130l-8 14m76-14l8 14M11 144h94" stroke="#abc4ff" strokeWidth="4" strokeLinecap="round"/>
        </g>
        <g fill="#c2d4ff" opacity="0.65"><circle cx="675" cy="62" r="1.5"/><circle cx="770" cy="108" r="1"/><circle cx="925" cy="55" r="1.5"/><circle cx="1135" cy="105" r="1"/></g>
      </svg>
      <div style={{ display: "flex", flexDirection: "column", position: "absolute", left: 68, top: 63, width: 590 }}>
        <div style={{ display: "flex", fontSize: 66, fontWeight: 700, letterSpacing: "-2.6px", lineHeight: 1.1 }}>Campus rides,<br />better together.</div>
        <div style={{ display: "flex", marginTop: 18, color: "#c2d4ff", fontSize: 27, lineHeight: 1.35 }}>Find a cab share to or from<br />BITS Hyderabad.</div>
      </div>
      <div style={{ display: "flex", position: "absolute", left: 68, bottom: 63, color: "#a3a3a3", fontSize: 24, fontWeight: 600, letterSpacing: "-0.5px" }}>HopAlong</div>
    </div>, size
  );
}
