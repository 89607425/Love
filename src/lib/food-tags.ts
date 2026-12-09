// 菜品标签词表：前后端共用的唯一真源。
// 分三组，每组最多选 1 个，合计 1-3 个标签。

export const FOOD_TAG_GROUPS = [
  { name: "口味", tags: ["清淡", "重口", "辣", "甜"] },
  { name: "形态", tags: ["主食", "大菜", "汤粥", "烧烤", "火锅", "小吃快餐"] },
  { name: "场景", tags: ["一人食", "聚餐"] },
] as const;

export const FOOD_TAGS: string[] = FOOD_TAG_GROUPS.flatMap((g) => [...g.tags]);

export const MAX_TAGS = 3;

const TAG_TO_GROUP = new Map<string, string>();
for (const group of FOOD_TAG_GROUPS) {
  for (const tag of group.tags) TAG_TO_GROUP.set(tag, group.name);
}

export function groupOfTag(tag: string): string | undefined {
  return TAG_TO_GROUP.get(tag);
}

export type TagValidation =
  | { ok: true; tags: string[] }
  | { ok: false; error: string };

/** 校验并规范化标签：必须是 1-3 个合法词表标签，且同一组最多选 1 个。 */
export function validateFoodTags(input: unknown): TagValidation {
  if (input === undefined || input === null || !Array.isArray(input)) {
    return { ok: false, error: "至少选 1 个标签" };
  }
  const tags = input.filter((t): t is string => typeof t === "string").map((t) => t.trim());
  if (tags.length === 0) return { ok: false, error: "至少选 1 个标签" };
  if (tags.length > MAX_TAGS) return { ok: false, error: `最多选 ${MAX_TAGS} 个标签` };
  if (new Set(tags).size !== tags.length) return { ok: false, error: "标签不能重复" };
  const groups = new Set<string>();
  for (const tag of tags) {
    const group = groupOfTag(tag);
    if (!group) return { ok: false, error: `未知标签：${tag}` };
    if (groups.has(group)) return { ok: false, error: `同一类标签最多选 1 个（${group}）` };
    groups.add(group);
  }
  return { ok: true, tags };
}
