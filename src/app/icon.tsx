export const size = {
  width: 32,
  height: 32,
};

export default function Icon() {
  return (
    <svg
      aria-label="Governor"
      width={size.width}
      height={size.height}
      viewBox="0 0 32 32"
      role="img"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="2" y="2" width="28" height="28" rx="8" fill="#0A4C5C" />
      <path d="M10 22v-12h3.6v8.5h6.8V10h3.6v12H10Z" fill="#FFF5EA" />
    </svg>
  );
}
