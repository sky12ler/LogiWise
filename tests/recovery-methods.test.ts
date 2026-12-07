import { describe, expect, it } from "vitest";
import { categoryDefinitions } from "../lib/incident-taxonomy";
import { categoryOptions } from "../lib/recovery-options";
import { methodCategories, methodOfOption, methodOptionNames, type RecoveryMethodId } from "../lib/recovery-methods";

describe("recovery methods", () => {
  const allOptions = categoryDefinitions.flatMap(({ key, label }) => (categoryOptions(key)?.options ?? []).map((option) => ({ category: label, name: option.name })));

  it("maps every registry option to a recovery method", () => {
    const unmapped = allOptions.filter(({ name }) => !methodOfOption(name));
    expect(unmapped).toEqual([]);
  });

  it("does not list an option name under two methods or names that no longer exist", () => {
    const listed = Object.values(methodOptionNames).flat();
    expect(new Set(listed).size).toBe(listed.length);
    const known = new Set(allOptions.map(({ name }) => name));
    expect(listed.filter((name) => !known.has(name))).toEqual([]);
  });

  it("gives every method at least one incident category", () => {
    for (const method of Object.keys(methodOptionNames) as RecoveryMethodId[]) expect(methodCategories(method).length).toBeGreaterThan(0);
  });
});
