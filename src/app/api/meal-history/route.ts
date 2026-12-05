import { NextRequest, NextResponse } from "next/server";
import { getMealHistory, recordMeal } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const history = await getMealHistory();
  return NextResponse.json(history, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(req: NextRequest) {
  const { dishId, dishName } = await req.json();
  if (typeof dishId !== "number" || typeof dishName !== "string") {
    return NextResponse.json({ error: "参数不对" }, { status: 400 });
  }
  const record = await recordMeal({ id: dishId, name: dishName, created_at: "" });
  return NextResponse.json(record, { status: 201 });
}
