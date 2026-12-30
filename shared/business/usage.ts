export type ChatUsage = { remaining: number; minutes: number | null }[];

export function usageLabel(usage?: ChatUsage) {
  const format = (remaining: number) =>
    remaining.toLocaleString("cs-CZ", { maximumFractionDigits: 2 }) + " %";
  return {
    short: usage?.length ? format(usage[0]!.remaining) : "—",
    full: usage?.length
      ? usage
          .map(({ remaining, minutes }) => {
            const period =
              minutes === 10080
                ? "týdenního limitu"
                : minutes === 1440
                  ? "denního limitu"
                  : minutes && minutes % 60 === 0
                    ? "limitu na " + minutes / 60 + " h"
                    : minutes
                      ? "limitu na " + minutes + " min"
                      : "limitu";
            return "Zbývá " + format(remaining) + " z " + period + " účtu";
          })
          .join(" · ")
      : "Zbývající limit účtu není dostupný",
  };
}
