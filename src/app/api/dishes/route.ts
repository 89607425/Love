import { NextRequest, NextResponse } from "next/server";
import { getDishes, createDish } from "@/lib/db";
import { validateFoodTags } from "@/lib/food-tags";

export const dynamic = "force-dynamic";

export async function GET() {
  const dishes = await getDishes();
  return NextResponse.json(dishes, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(req: NextRequest) {
  const { name, tags } = await req.json();
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) {
    return NextResponse.json({ error: "菜名不能为空" }, { status: 400 });
  }
  const validated = validateFoodTags(tags);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const dish = await createDish(trimmed, validated.tags);
  if (!dish) {
    return NextResponse.json({ error: "这道菜已经在库里了" }, { status: 409 });
  }
  return NextResponse.json(dish, { status: 201 });
}
