import { useTranslations } from "next-intl";

/** Plain words for a Mason stage or question kind; an unknown value from a newer engine is shown without underscores. */
export function useMasonLabel(group: "stage" | "kind"): (value: string) => string {
  const t = useTranslations("masonCommon");
  return (value) => (/^\w+$/.test(value) && t.has(`${group}.${value}`) ? t(`${group}.${value}`) : value.replaceAll("_", " "));
}
