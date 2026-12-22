import { el } from "./ui";

// Constrain submitted choices to the list the view actually offered.
export function choice<T extends string>(
  title: string,
  values: readonly T[],
  selected: T,
  change: (value: T) => void,
) {
  const label = el("label", title, "field");
  const select = el("select");
  for (const value of values) {
    const option = el("option", value);
    option.selected = value === selected;
    select.append(option);
  }
  select.addEventListener("change", () => {
    const chosen = values.find((value) => value === select.value);
    if (chosen) change(chosen);
  });
  label.append(select);
  return label;
}
