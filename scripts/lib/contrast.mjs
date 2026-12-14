/** WCAG 2.x contrast maths used to gate the CARBONE token pairs. */

const hexToRgb = (hex) => {
  const value = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(value)) {
    throw new Error(`'${hex}' is not a hex colour.`);
  }
  const full = value.length === 3
    ? value.split("").map((char) => char + char).join("")
    : value;
  return [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16));
};

const channel = (value) => {
  const srgb = value / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex) => {
  const [r, g, b] = hexToRgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** Returns the WCAG contrast ratio between two hex colours (1 to 21). */
export function contrastRatio(foreground, background) {
  const first = luminance(foreground);
  const second = luminance(background);
  const [light, dark] = first >= second ? [first, second] : [second, first];
  return (light + 0.05) / (dark + 0.05);
}