// The setup window's page of the WeakAuras: bring them in, switch them, size and place them; an aura that cannot work here says why.

import type { ClientLocale } from "../../locale/ClientLocale.ts";
import { AURA_LABELS } from "../setupLabels.ts";
import type { AuraLayer } from "./AuraLayer.ts";
import type { AuraStore } from "./auraStore.ts";
import { below, isGroup, readAuras, type Aura } from "./model.ts";

export function auraPage(locale: ClientLocale, store: AuraStore, layer: AuraLayer): { label: string; build(root: HTMLElement): void; left(): void } {
  const l = AURA_LABELS[locale], open = new Set<string>();
  let said: { text: string; bad: boolean } | null = null, pasted = "";
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); e.textContent = text; e.className = cls; return e; };
  const button = (text: string, run: () => void): HTMLButtonElement => { const b = el("button", text); b.type = "button"; b.addEventListener("click", run); return b; };
  const build = (root: HTMLElement): void => {
    layer.editing = true;
    const again = (): void => { const top = root.scrollTop; root.replaceChildren(); build(root); root.scrollTop = top; };
    const take = async (text: string): Promise<void> => {
      try {
        const auras = await readAuras(text), leaves = auras.filter((a) => !isGroup(a)), good = leaves.filter((a) => !a.problems.length).length;
        if (!auras.length) said = { text: l.none, bad: true };
        else if (!store.add(auras)) said = { text: l.full, bad: true };
        else { said = { text: l.taken.replace("%n", String(leaves.length)).replace("%m", String(good)), bad: false }; pasted = ""; }
      } catch { said = { text: l.none, bad: true }; }
      if (layer.editing) again();
    };
    root.append(el("p", l.hint));
    const row = el("div", "", "row2"), input = el("input"), area = el("textarea");
    input.type = "file"; input.accept = ".lua,.bak,.txt"; input.hidden = true;
    input.addEventListener("change", () => { const file = input.files?.[0]; if (file) void file.text().then(take); });
    row.append(button(l.file, () => input.click()), input);
    area.rows = 2; area.style.width = "100%"; area.placeholder = l.paste; area.value = pasted;
    area.addEventListener("input", () => { pasted = area.value; });
    const paste = el("div", "", "row2");
    paste.append(button(l.take, () => { void take(area.value); }));
    root.append(row, el("p", l.where), area, paste);
    if (said) root.append(el("p", said.text, said.bad ? "bad" : "said"));
    if (!store.auras.length) return;

    const show = el("label"), tick = el("input"), size = el("label"), slider = el("input"), percent = el("span", ` ${Math.round(store.scale * 100)} %`);
    tick.type = "checkbox"; tick.checked = store.show;
    tick.addEventListener("change", () => { store.setShow(tick.checked); layer.update(); });
    show.append(tick, ` ${l.show}`);
    slider.type = "range"; slider.min = "0.5"; slider.max = "1.5"; slider.step = "0.01"; slider.value = String(store.scale);
    slider.addEventListener("input", () => { store.setScale(Number(slider.value)); percent.textContent = ` ${Math.round(store.scale * 100)} %`; layer.update(); });
    size.append(`${l.scale} `, slider, percent);
    root.append(show, size, el("p", l.scaleHint), el("p", l.moveHint), el("p", l.off));

    const line = (aura: Aura, depth: number): void => {
      const row = el("div", "", "line"), name = el("span"), box = el("input"), group = isGroup(aura), leaves = group ? store.leaves(aura.id) : [], all = group ? below(store.auras, aura.id).filter((a) => !isGroup(a)).length : 0;
      const can = group ? leaves.length > 0 : !aura.problems.length;
      name.style.paddingLeft = `${depth * 16}px`;
      box.type = "checkbox"; box.disabled = !can; box.checked = can && store.isOn(aura);
      box.indeterminate = group && box.checked && leaves.some((a) => !store.isOn(a));
      box.addEventListener("change", () => { store.turn(aura.id, box.checked); layer.update(); again(); });
      name.append(box, " ");
      if (group) name.append(button(`${open.has(aura.id) ? "▾" : "▸"} ${aura.id}`, () => { if (!open.delete(aura.id)) open.add(aura.id); again(); }), ` ${l.works.replace("%n", String(leaves.length)).replace("%m", String(all))}`);
      else { name.append(aura.id); const why = [...aura.problems.map((p) => l.problems[p]), ...(aura.problems.length ? [] : aura.lacks.map((k) => l.lacks[k]))].join(", "); if (why) name.append(" ", el("small", `(${why})`, aura.problems.length ? "bad" : "")); }
      row.append(name);
      if (depth === 0) {
        if (store.moved[aura.id]) row.append(button(l.back, () => { store.move(aura.id, null); layer.update(); again(); }));
        const gone = button(l.remove, () => { if (gone.dataset.sure !== "1") { gone.dataset.sure = "1"; gone.textContent = l.sure; return; } store.remove(aura.id); layer.update(); again(); });
        row.append(gone);
      }
      root.append(row);
      if (group && open.has(aura.id)) for (const child of store.auras.filter((a) => a.parent === aura.id)) line(child, depth + 1);
    };
    for (const aura of store.auras) if (aura.parent === null) line(aura, 0);
  };
  return { label: l.title, build, left: () => { layer.editing = false; said = null; } };
}
