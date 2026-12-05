"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Dish, MealRecord } from "@/lib/db";
import Nav from "@/components/Nav";

type Tab = "spin" | "library" | "history";

// 最近 7 天吃过的降权（不是拉黑——拒绝不留痕，这里只按"吃过"这个事实调概率）
const RECENT_DAYS = 7;

function prettyDate(d: string) {
  const parts = d.split("-");
  return parts.length === 3 ? `${Number(parts[1])}月${Number(parts[2])}日` : d;
}

function weightedPool(candidates: Dish[], history: MealRecord[]): Dish[] {
  const cutoff = Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000;
  const recentNames = new Set(
    history
      .filter((h) => new Date(h.created_at).getTime() >= cutoff)
      .map((h) => h.dish_name)
  );
  const pool: Dish[] = [];
  for (const d of candidates) {
    pool.push(d);
    if (!recentNames.has(d.name)) {
      pool.push(d, d); // 近期没吃过的权重 ×3
    }
  }
  return pool;
}

export default function FoodPage() {
  const [tab, setTab] = useState<Tab>("spin");
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [history, setHistory] = useState<MealRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [current, setCurrent] = useState<Dish | null>(null);
  const [excluded, setExcluded] = useState<number[]>([]); // 本次会话换掉的，页面一走就没
  const [display, setDisplay] = useState("今天吃什么？");
  const [spinning, setSpinning] = useState(false);
  const [justPicked, setJustPicked] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 菜库管理
  const [newDish, setNewDish] = useState("");
  const [dishError, setDishError] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");

  const fetchDishes = useCallback(async () => {
    const res = await fetch("/api/dishes", { cache: "no-store" });
    setDishes(await res.json());
  }, []);
  const fetchHistory = useCallback(async () => {
    const res = await fetch("/api/meal-history", { cache: "no-store" });
    setHistory(await res.json());
  }, []);

  useEffect(() => {
    Promise.all([fetchDishes(), fetchHistory()]).finally(() => setLoading(false));
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [fetchDishes, fetchHistory]);

  const available = useMemo(
    () => dishes.filter((d) => !excluded.includes(d.id)),
    [dishes, excluded]
  );
  const pool = useMemo(
    () => weightedPool(available, history),
    [available, history]
  );

  const runSpin = useCallback(
    (candidates: Dish[], duration: number, onDone: (d: Dish) => void) => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (candidates.length === 0) return;
      const weighted = weightedPool(candidates, history);
      const final = weighted[Math.floor(Math.random() * weighted.length)];
      setSpinning(true);
      setJustPicked(false);
      const start = Date.now();
      timerRef.current = setInterval(() => {
        const pick = weighted[Math.floor(Math.random() * weighted.length)];
        setDisplay(pick.name);
        if (Date.now() - start >= duration) {
          if (timerRef.current) clearInterval(timerRef.current);
          timerRef.current = null;
          setDisplay(final.name);
          setCurrent(final);
          setSpinning(false);
          onDone(final);
        }
      }, 75);
    },
    [history]
  );

  const handleSpin = () => {
    if (spinning || available.length === 0) return;
    runSpin(available, 900, () => {});
  };

  const handleNext = () => {
    if (spinning) return;
    const nextExcluded = current ? [...excluded, current.id] : excluded;
    const rest = dishes.filter((d) => !nextExcluded.includes(d.id));
    setExcluded(nextExcluded);
    if (rest.length === 0) {
      setCurrent(null);
      setDisplay("没有别的了，先换个心情吧");
      return;
    }
    runSpin(rest, 400, () => {});
  };

  const handlePick = async () => {
    if (!current || spinning) return;
    const dish = current;
    const res = await fetch("/api/meal-history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dishId: dish.id, dishName: dish.name }),
    });
    if (res.ok) {
      await fetchHistory();
      setCurrent(null);
      setExcluded([]); // 一次会话结束，排除集清空
      setDisplay("今天吃什么？");
      setJustPicked(true);
    }
  };

  const addDish = async () => {
    const name = newDish.trim();
    if (!name) return;
    const res = await fetch("/api/dishes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.ok) {
      setNewDish("");
      setDishError("");
      fetchDishes();
    } else {
      const data = await res.json().catch(() => ({}));
      setDishError(data.error || "添加失败");
    }
  };

  const saveDish = async (id: number) => {
    const name = editName.trim();
    if (!name) return;
    const res = await fetch(`/api/dishes/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (res.ok) {
      setEditingId(null);
      setDishError("");
      fetchDishes();
    } else {
      const data = await res.json().catch(() => ({}));
      setDishError(data.error || "改名失败");
    }
  };

  const removeDish = async (id: number, name: string) => {
    if (!confirm(`从菜库删掉「${name}」吗？历史记录会保留。`)) return;
    await fetch(`/api/dishes/${id}`, { method: "DELETE" });
    fetchDishes();
    if (current?.id === id) {
      setCurrent(null);
      setExcluded([]);
      setDisplay("今天吃什么？");
    }
  };

  const groupedHistory = useMemo(() => {
    const map = new Map<string, MealRecord[]>();
    for (const h of history) {
      const arr = map.get(h.eaten_date) || [];
      arr.push(h);
      map.set(h.eaten_date, arr);
    }
    return Array.from(map.entries());
  }, [history]);

  return (
    <div className="h-dvh flex flex-col relative overflow-hidden">
      <div
        className="absolute inset-0 bg-cover bg-center bg-fixed opacity-15 pointer-events-none"
        style={{ backgroundImage: "url(/backgrounds/one.webp)" }}
      />

      <div className="relative z-10 flex flex-col flex-1 min-h-0 pb-16">
        <header className="text-center pt-8 pb-3 px-4 shrink-0">
          <h1 className="text-2xl font-bold text-gray-800">🍚 今天吃什么</h1>
          <p className="text-xs text-gray-400 mt-1">摇一摇，今晚不纠结</p>
        </header>

        <div className="flex justify-center gap-2 px-4 pb-3 shrink-0">
          {[
            { key: "spin" as const, label: "转盘" },
            { key: "library" as const, label: "菜库" },
            { key: "history" as const, label: "记录" },
          ].map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
                tab === t.key
                  ? "bg-rose-500 text-white"
                  : "bg-white text-gray-500 border border-rose-100"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-4 pb-4">
          {loading ? (
            <p className="text-center text-gray-400 text-sm py-16">加载中...</p>
          ) : tab === "spin" ? (
            <SpinPanel
              display={display}
              current={current}
              spinning={spinning}
              justPicked={justPicked}
              total={dishes.length}
              excludedCount={excluded.length}
              onSpin={handleSpin}
              onNext={handleNext}
              onPick={handlePick}
            />
          ) : tab === "library" ? (
            <LibraryPanel
              dishes={dishes}
              newDish={newDish}
              setNewDish={setNewDish}
              dishError={dishError}
              editingId={editingId}
              editName={editName}
              setEditName={setEditName}
              setEditingId={setEditingId}
              onAdd={addDish}
              onEdit={saveDish}
              onDelete={removeDish}
            />
          ) : (
            <HistoryPanel grouped={groupedHistory} />
          )}
        </div>
      </div>

      <Nav />
    </div>
  );
}

function SpinPanel({
  display,
  current,
  spinning,
  justPicked,
  total,
  excludedCount,
  onSpin,
  onNext,
  onPick,
}: {
  display: string;
  current: Dish | null;
  spinning: boolean;
  justPicked: boolean;
  total: number;
  excludedCount: number;
  onSpin: () => void;
  onNext: () => void;
  onPick: () => void;
}) {
  if (total === 0) {
    return (
      <div className="text-center py-16">
        <p className="text-4xl mb-3">🍽️</p>
        <p className="text-gray-400 text-sm">菜库是空的</p>
        <p className="text-gray-400 text-sm">去「菜库」加几道菜吧</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-full py-6">
      {justPicked && (
        <p className="text-sm text-rose-500 font-medium mb-4 animate-slide-up">
          ✓ 记下了，就吃这个
        </p>
      )}
      <div
        className={`w-56 h-56 rounded-full flex items-center justify-center text-center px-6 transition-all duration-300 ${
          spinning
            ? "bg-rose-200 scale-105"
            : current
            ? "bg-rose-100"
            : "bg-white border-2 border-dashed border-rose-200"
        }`}
      >
        <span
          className={`text-2xl font-bold leading-snug break-all ${
            current ? "text-rose-700" : "text-gray-400"
          } ${spinning ? "opacity-70" : ""}`}
        >
          {display}
        </span>
      </div>

      <div className="mt-8 w-full max-w-xs space-y-3">
        {!current ? (
          <button
            onClick={onSpin}
            disabled={spinning}
            className="w-full py-3.5 bg-rose-500 text-white rounded-2xl font-medium text-base hover:bg-rose-600 transition-colors disabled:opacity-50 active:scale-[0.98]"
          >
            {spinning ? "摇一摇中..." : "🍚 今天吃什么"}
          </button>
        ) : (
          <>
            <button
              onClick={onNext}
              disabled={spinning}
              className="w-full py-3.5 bg-white border border-rose-200 text-rose-500 rounded-2xl font-medium hover:bg-rose-50 transition-colors disabled:opacity-50 active:scale-[0.98]"
            >
              🔄 换一个
            </button>
            <button
              onClick={onPick}
              disabled={spinning}
              className="w-full py-3.5 bg-rose-500 text-white rounded-2xl font-medium hover:bg-rose-600 transition-colors disabled:opacity-50 active:scale-[0.98]"
            >
              ✓ 就它了
            </button>
          </>
        )}
      </div>

      <p className="mt-5 text-[11px] text-gray-400 text-center">
        菜库共 {total} 道{excludedCount > 0 ? ` · 本次已跳过 ${excludedCount} 道` : ""}
      </p>
      <p className="mt-1 text-[11px] text-gray-300 text-center">
        换掉只在这次有效，不会记进黑名单
      </p>
    </div>
  );
}

function LibraryPanel({
  dishes,
  newDish,
  setNewDish,
  dishError,
  editingId,
  editName,
  setEditName,
  setEditingId,
  onAdd,
  onEdit,
  onDelete,
}: {
  dishes: Dish[];
  newDish: string;
  setNewDish: (v: string) => void;
  dishError: string;
  editingId: number | null;
  editName: string;
  setEditName: (v: string) => void;
  setEditingId: (v: number | null) => void;
  onAdd: () => void;
  onEdit: (id: number) => void;
  onDelete: (id: number, name: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input
          value={newDish}
          onChange={(e) => setNewDish(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onAdd();
          }}
          placeholder="加一道菜..."
          className="flex-1 px-4 py-2.5 rounded-xl border border-gray-200 focus:border-rose-300 focus:ring-2 focus:ring-rose-100 outline-none text-sm"
        />
        <button
          onClick={onAdd}
          disabled={!newDish.trim()}
          className="px-5 py-2.5 bg-rose-500 text-white rounded-xl font-medium disabled:opacity-40 shrink-0"
        >
          添加
        </button>
      </div>
      {dishError && <p className="text-xs text-red-500 px-1">{dishError}</p>}

      <p className="text-xs text-gray-400 px-1">共 {dishes.length} 道 · 两人都能改</p>

      <div className="space-y-2">
        {dishes.map((d) => (
          <div
            key={d.id}
            className="flex items-center gap-2 bg-white border border-rose-100 rounded-xl px-3 py-2.5"
          >
            {editingId === d.id ? (
              <>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") onEdit(d.id);
                    if (e.key === "Escape") setEditingId(null);
                  }}
                  autoFocus
                  className="flex-1 px-3 py-1.5 rounded-lg border border-rose-200 outline-none text-sm"
                />
                <button
                  onClick={() => onEdit(d.id)}
                  className="text-rose-500 text-xs shrink-0"
                >
                  保存
                </button>
                <button
                  onClick={() => setEditingId(null)}
                  className="text-gray-400 text-xs shrink-0"
                >
                  取消
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 text-sm text-gray-700">{d.name}</span>
                <button
                  onClick={() => {
                    setEditingId(d.id);
                    setEditName(d.name);
                  }}
                  className="text-gray-400 hover:text-rose-500 text-xs shrink-0 px-1"
                >
                  改
                </button>
                <button
                  onClick={() => onDelete(d.id, d.name)}
                  className="text-gray-300 hover:text-red-500 text-sm shrink-0 px-1"
                >
                  ✕
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function HistoryPanel({ grouped }: { grouped: [string, MealRecord[]][] }) {
  if (grouped.length === 0) {
    return (
      <div className="text-center py-16">
        <p className="text-4xl mb-3">📖</p>
        <p className="text-gray-400 text-sm">还没有吃饭记录</p>
        <p className="text-gray-400 text-sm">摇到想吃的，点「就它了」</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {grouped.map(([date, records]) => (
        <div key={date}>
          <h2 className="text-xs font-semibold text-gray-400 mb-2 px-1">
            {prettyDate(date)}
          </h2>
          <div className="space-y-1.5">
            {records.map((r) => (
              <div
                key={r.id}
                className="bg-white border border-rose-100 rounded-xl px-4 py-2.5 text-sm text-gray-700"
              >
                {r.dish_name}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
