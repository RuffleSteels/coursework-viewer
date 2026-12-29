export function VellumMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, display: "block" }}
    >
      <polygon points="18.2,27.5 30.2,6 23.2,2.5 14.2,19.8" fill="#c8b97a" />
      <polygon points="18.2,27.5 14.2,19.8 16.4,27.5" fill="#9c8d55" />
      <polygon points="1.8,6 8.8,2.5 18.2,27.5 11.1,27.5" fill="#e8e4dc" />
    </svg>
  );
}

export function VellumWordmark({ size = 28 }: { size?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "10px", lineHeight: 1 }}>
      <VellumMark size={size} />
      <span style={{ lineHeight: 1, transform: "translateY(-2px)" }}>Vellum</span>
    </span>
  );
}
