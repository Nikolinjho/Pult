export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];

export function seasonOfDate(date: Date): Season {
  const month = date.getMonth();
  if (month === 11 || month < 2) return "winter";
  if (month < 5) return "spring";
  if (month < 8) return "summer";
  return "autumn";
}

export interface Tone {
  tree: string;
  code: string;
}

export interface SeasonLook {
  crown: readonly Tone[];
  hedge: readonly Tone[];
  ground: readonly Tone[];
  bed: Tone;
  slabTop: string;
  slabSide: string;
  trunk: string;
  falling: { color: string; count: number; speed: number; size: number };
}

export const SEASON_LOOKS: Record<Season, SeasonLook> = {
  spring: {
    crown: [
      { tree: "#f7b3cb", code: "#b13a72" },
      { tree: "#f08fb3", code: "#a52f68" },
      { tree: "#fbd0de", code: "#bb4780" },
      { tree: "#e8749f", code: "#992860" },
      { tree: "#f39cbb", code: "#ab356d" },
    ],
    hedge: [
      { tree: "#7fb85a", code: "#3c7431" },
      { tree: "#6aa64c", code: "#34692c" },
      { tree: "#97c86c", code: "#457d36" },
    ],
    ground: [
      { tree: "#f6b9cd", code: "#ab356d" },
      { tree: "#8fc266", code: "#3c7431" },
    ],
    bed: { tree: "#e65f94", code: "#8f2558" },
    slabTop: "#e9f3da",
    slabSide: "#b9c99b",
    trunk: "#7a5a4c",
    falling: { color: "#f39cbb", count: 34, speed: 0.07, size: 0.75 },
  },
  summer: {
    crown: [
      { tree: "#5fa843", code: "#2f6e2c" },
      { tree: "#4c9639", code: "#286226" },
      { tree: "#7bbd4f", code: "#3a7930" },
      { tree: "#3f8534", code: "#225722" },
      { tree: "#8fca5a", code: "#417f33" },
    ],
    hedge: [
      { tree: "#4e9140", code: "#285f29" },
      { tree: "#64a54a", code: "#316c2e" },
      { tree: "#3f7f38", code: "#205323" },
    ],
    ground: [
      { tree: "#7cb850", code: "#3a7930" },
      { tree: "#a4cf62", code: "#417f33" },
    ],
    bed: { tree: "#3f95c4", code: "#1f5f8c" },
    slabTop: "#e6f0cb",
    slabSide: "#b5c488",
    trunk: "#76543c",
    falling: { color: "#f2c94c", count: 14, speed: 0.018, size: 0.42 },
  },
  autumn: {
    crown: [
      { tree: "#e8862e", code: "#a8481a" },
      { tree: "#d9622a", code: "#983a18" },
      { tree: "#f0a93c", code: "#a55a12" },
      { tree: "#c44a28", code: "#862c17" },
      { tree: "#ec9732", code: "#a65015" },
    ],
    hedge: [
      { tree: "#a3713a", code: "#744518" },
      { tree: "#8f9a45", code: "#5c6120" },
      { tree: "#b8823c", code: "#7d4a16" },
    ],
    ground: [
      { tree: "#e08a35", code: "#a8481a" },
      { tree: "#cf5a2b", code: "#983a18" },
      { tree: "#efb548", code: "#a55a12" },
    ],
    bed: { tree: "#ef8a2c", code: "#a34a12" },
    slabTop: "#f6ead3",
    slabSide: "#d0b78c",
    trunk: "#6e4c3a",
    falling: { color: "#e07b30", count: 30, speed: 0.075, size: 1.1 },
  },
  winter: {
    crown: [
      { tree: "#2f7d59", code: "#1c5a41" },
      { tree: "#256b4c", code: "#174d38" },
      { tree: "#3c9168", code: "#24694b" },
      { tree: "#1d5a41", code: "#124230" },
      { tree: "#4a9d70", code: "#2a7050" },
    ],
    hedge: [
      { tree: "#2f7a58", code: "#1a553d" },
      { tree: "#256749", code: "#154836" },
      { tree: "#418f68", code: "#235f47" },
    ],
    ground: [
      { tree: "#4a9d70", code: "#1c5a41" },
      { tree: "#2f7d59", code: "#174d38" },
    ],
    bed: { tree: "#d23b4e", code: "#93233a" },
    slabTop: "#f3f7fc",
    slabSide: "#c3cfde",
    trunk: "#66483a",
    falling: { color: "#bccfe6", count: 46, speed: 0.05, size: 0.62 },
  },
};
