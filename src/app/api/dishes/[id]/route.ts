import { NextRequest, NextResponse } from "next/server";
import { updateDish, deleteDish } from "@/lib/db";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const { name } = await req.json();
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) {
    return NextResponse.json({ error: "菜名不能为空" }, { status: 400 });
  }
  const dish = await updateDish(Number(id), trimmed);
  if (!dish) {
    return NextResponse.json({ error: "菜品不存在" }, { status: 404 });
  }
  return NextResponse.json(dish);
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  await deleteDish(Number(id));
  return NextResponse.json({ success: true });
}
