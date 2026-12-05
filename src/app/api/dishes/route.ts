import { NextRequest, NextResponse } from "next/server";
import { getDishes, createDish } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const dishes = await getDishes();
  return NextResponse.json(dishes, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(req: NextRequest) {
  const { name } = await req.json();
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) {
    return NextResponse.json({ error: "菜名不能为空" }, { status: 400 });
  }
  const dish = await createDish(trimmed);
  if (!dish) {
    return NextResponse.json({ error: "这道菜已经在库里了" }, { status: 409 });
  }
  return NextResponse.json(dish, { status: 201 });
}
