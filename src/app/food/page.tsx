"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Dish, MealRecord } from "@/lib/db";
import { FOOD_TAG_GROUPS, FOOD_TAGS, MAX_TAGS } from "@/lib/food-tags";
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

function toggleGroupTag(selected: string[], groupTags: readonly string[], tag: string): string[] {
  const inGroup = groupTags.filter((t) => selected.includes(t));
  if (inGroup.includes(tag)) {
    // 同一组再点一次 = 取消这个标签
    return selected.filter((t) => t !== tag);
  }
  // 同一组最多 1 个：先移除本组其他标签，再加新的
  return [...selected.filter((t) => !groupTags.includes(t)), tag];
}

export default function FoodPage() {
  const [tab, setTab] = useState<Tab>("spin");
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [history, setHistory] = useState<MealRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [current, setCurrent] = useState<Dish | null>(null);
  const [excluded, setExcluded] = useState<number[]>([]); // 本次会话换掉的，页面一走就没
  const [shortlist, setShortlist] = useState<Dish[]>([]); // 决赛圈，同样会话内存
  const [activeTag, setActiveTag] = useState<string | null>(null); // 转盘筛选：null=全部
  const [display, setDisplay] = useState("今天吃什么？");
  const [spinning, setSpinning] = useState(false);
  const [justPicked, setJustPicked] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 菜库管理
  const [newDish, setNewDish] = useState("");
  const [newTags, setNewTags] = useState<string[]>([]);
  const [dishError, setDishError] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");
  const [editTags, setEditTags] = useState<string[]>([]);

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

  const tagFiltered = useMemo(
    () => (activeTag ? dishes.filter((d) => d.tags.includes(activeTag)) : dishes),
    [dishes, activeTag]
  );
  const available = useMemo(
    () => tagFiltered.filter((d) => !excluded.includes(d.id)),
    [tagFiltered, excluded]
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
    const rest = dishes.filter(
      (d) => (!activeTag || d.tags.includes(activeTag)) && !nextExcluded.includes(d.id)
    );
    setExcluded(nextExcluded);
    if (rest.length === 0) {
      setCurrent(null);
      setDisplay("没有别的了，换个分类或先换个心情吧");
      return;
    }
    runSpin(rest, 400, () => {});
  };

  const handleAddToShortlist = () => {
    if (spinning || !current) return;
    if (!shortlist.some((d) => d.id === current.id)) {
      setShortlist([...shortlist, current]);
    }
    // 加入决赛圈后这道也本轮不再摇到，接着摇下一个
    const nextExcluded = [...excluded, current.id];
    const rest = dishes.filter(
      (d) => (!activeTag || d.tags.includes(activeTag)) && !nextExcluded.includes(d.id)
    );
    setExcluded(nextExcluded);
    if (rest.length === 0) {
      setCurrent(null);
      setDisplay("都进决赛圈了，从下面挑一个吧");
      return;
    }
    runSpin(rest, 400, () => {});
  };

  const handleRemoveFromShortlist = (id: number) => {
    // 移出决赛圈：本轮仍不再出现（已经看过它了）
    setShortlist((s) => s.filter((d) => d.id !== id));
    setExcluded((e) => (e.includes(id) ? e : [...e, id]));
  };

  const settle = async (dish: Dish) => {
    if (spinning) return;
    const res = await fetch("/api/meal-history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dishId: dish.id, dishName: dish.name }),
    });
    if (res.ok) {
      await fetchHistory();
      setCurrent(null);
      setExcluded([]); // 一次会话结束，排除集清空
      setShortlist([]); // 决赛圈一起清空
      setDisplay("今天吃什么？");
      setJustPicked(true);
    }
  };

  const handlePick = () => {
    if (current) settle(current);
  };

  const handlePickFromShortlist = (dish: Dish) => settle(dish);

  const handleTagChange = (tag: string | null) => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setActiveTag(tag);
    setSpinning(false);
    setCurrent(null);
    setExcluded([]);
    setDisplay("今天吃什么？");
  };

  const addDish = async () => {
    const name = newDish.trim();
    if (!name || newTags.length === 0) return;
    const res = await fetch("/api/dishes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, tags: newTags }),
    });
    if (res.ok) {
      setNewDish("");
      setNewTags([]);
      setDishError("");
      fetchDishes();
    } else {
      const data = await res.json().catch(() => ({}));
      setDishError(data.error || "添加失败");
    }
  };

  const saveDish = async (id: number) => {
    const name = editName.trim();
    if (!name || editTags.length === 0) return;
    const res = await fetch(`/api/dishes/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, tags: editTags }),
    });
    if (res.ok) {
      setEditingId(null);
      setDishError("");
      fetchDishes();
    } else {
      const data = await res.json().catch(() => ({}));
      setDishError(data.error || "保存失败");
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
    setShortlist((s) => s.filter((d) => d.id !== id));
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
              total={pool.length}
              excludedCount={excluded.length}
              activeTag={activeTag}
              shortlist={shortlist}
              onTagChange={handleTagChange}
              onSpin={handleSpin}
              onNext={handleNext}
              onPick={handlePick}
              onAddToShortlist={handleAddToShortlist}
              onRemoveFromShortlist={handleRemoveFromShortlist}
              onPickFromShortlist={handlePickFromShortlist}
            />
          ) : tab === "library" ? (
            <LibraryPanel
              dishes={dishes}
              newDish={newDish}
              setNewDish={setNewDish}
              newTags={newTags}
              setNewTags={setNewTags}
              dishError={dishError}
              editingId={editingId}
              editName={editName}
              editTags={editTags}
              setEditName={setEditName}
              setEditTags={setEditTags}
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

function TagPicker({
  selected,
  onChange,
}: {
  selected: string[];
  onChange: (tags: string[]) => void;
}) {
  return (
    <div className="space-y-2">
      {FOOD_TAG_GROUPS.map((group) => (
        <div key={group.name}>
          <p className="text-[11px] text-gray-400 mb-1 px-0.5">{group.name}</p>
          <div className="flex flex-wrap gap-1.5">
            {group.tags.map((tag) => {
              const on = selected.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onChange(toggleGroupTag(selected, group.tags, tag))}
                  className={`px-2.5 py-1 rounded-full text-xs transition-colors ${
                    on
                      ? "bg-rose-500 text-white"
                      : "bg-white text-gray-500 border border-gray-200"
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <p className="text-[11px] text-gray-400 px-0.5">
        已选 {selected.length}/{MAX_TAGS} 个 · 每组最多 1 个
      </p>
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
  activeTag,
  shortlist,
  onTagChange,
  onSpin,
  onNext,
  onPick,
  onAddToShortlist,
  onRemoveFromShortlist,
  onPickFromShortlist,
}: {
  display: string;
  current: Dish | null;
  spinning: boolean;
  justPicked: boolean;
  total: number;
  excludedCount: number;
  activeTag: string | null;
  shortlist: Dish[];
  onTagChange: (tag: string | null) => void;
  onSpin: () => void;
  onNext: () => void;
  onPick: () => void;
  onAddToShortlist: () => void;
  onRemoveFromShortlist: (id: number) => void;
  onPickFromShortlist: (dish: Dish) => void;
}) {
  if (total === 0) {
    return (
      <div className="text-center py-16">
        <p className="text-4xl mb-3">🍽️</p>
        <p className="text-gray-400 text-sm">
          {activeTag ? `「${activeTag}」分类还没有菜` : "菜库是空的"}
        </p>
        <p className="text-gray-400 text-sm">
          {activeTag ? "换个分类，或去菜库给它加标签" : "去「菜库」加几道菜吧"}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center py-4">
      {/* 标签筛选：单选，横向可滑 */}
      <div className="w-full flex gap-1.5 overflow-x-auto pb-2 mb-2 shrink-0">
        <button
          onClick={() => onTagChange(null)}
          className={`px-3 py-1 rounded-full text-xs whitespace-nowrap shrink-0 transition-colors ${
            activeTag === null
              ? "bg-rose-500 text-white"
              : "bg-white text-gray-500 border border-gray-200"
          }`}
        >
          全部
        </button>
        {FOOD_TAGS.map((tag) => (
          <button
            key={tag}
            onClick={() => onTagChange(activeTag === tag ? null : tag)}
            className={`px-3 py-1 rounded-full text-xs whitespace-nowrap shrink-0 transition-colors ${
              activeTag === tag
                ? "bg-rose-500 text-white"
                : "bg-white text-gray-500 border border-gray-200"
            }`}
          >
            {tag}
          </button>
        ))}
      </div>

      {justPicked && (
        <p className="text-sm text-rose-500 font-medium mb-3 animate-slide-up">
          ✓ 记下了，就吃这个
        </p>
      )}
      <div
        className={`w-52 h-52 rounded-full flex items-center justify-center text-center px-5 transition-all duration-300 shrink-0 ${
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

      {current && current.tags.length > 0 && !spinning && (
        <div className="flex flex-wrap justify-center gap-1 mt-3">
          {current.tags.map((t) => (
            <span
              key={t}
              className="px-2 py-0.5 rounded-full text-[11px] bg-rose-50 text-rose-500"
            >
              {t}
            </span>
          ))}
        </div>
      )}

      <div className="mt-6 w-full max-w-xs space-y-2.5 shrink-0">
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
            <div className="flex gap-2">
              <button
                onClick={onNext}
                disabled={spinning}
                className="flex-1 py-3 bg-white border border-rose-200 text-rose-500 rounded-2xl font-medium hover:bg-rose-50 transition-colors disabled:opacity-50 active:scale-[0.98]"
              >
                🔄 换一个
              </button>
              <button
                onClick={onAddToShortlist}
                disabled={spinning}
                className="flex-1 py-3 bg-amber-50 border border-amber-200 text-amber-700 rounded-2xl font-medium hover:bg-amber-100 transition-colors disabled:opacity-50 active:scale-[0.98]"
              >
                ⭐ 留着
              </button>
            </div>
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

      {shortlist.length > 0 && (
        <div className="w-full max-w-xs mt-6 shrink-0">
          <div className="flex items-center justify-between px-1 mb-2">
            <p className="text-sm font-medium text-amber-700">
              🏆 决赛圈（{shortlist.length}）
            </p>
            <p className="text-[11px] text-gray-400">点一道直接定下来</p>
          </div>
          <div className="space-y-1.5">
            {shortlist.map((d) => (
              <div
                key={d.id}
                className="flex items-center gap-2 bg-amber-50/70 border border-amber-200 rounded-xl px-3 py-2.5"
              >
                <button
                  onClick={() => onPickFromShortlist(d)}
                  className="flex-1 text-left text-sm text-gray-800 font-medium"
                >
                  {d.name}
                </button>
                <button
                  onClick={() => onRemoveFromShortlist(d.id)}
                  className="text-amber-400 hover:text-red-500 text-sm px-1 shrink-0"
                  aria-label={`移出 ${d.name}`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="mt-5 text-[11px] text-gray-400 text-center shrink-0">
        可摇 {total} 道{excludedCount > 0 ? ` · 本次已跳过 ${excludedCount} 道` : ""}
      </p>
      <p className="mt-1 text-[11px] text-gray-300 text-center shrink-0">
        换掉、留着都只在本次有效，不留黑名单
      </p>
    </div>
  );
}

function LibraryPanel({
  dishes,
  newDish,
  setNewDish,
  newTags,
  setNewTags,
  dishError,
  editingId,
  editName,
  editTags,
  setEditName,
  setEditTags,
  setEditingId,
  onAdd,
  onEdit,
  onDelete,
}: {
  dishes: Dish[];
  newDish: string;
  setNewDish: (v: string) => void;
  newTags: string[];
  setNewTags: (v: string[]) => void;
  dishError: string;
  editingId: number | null;
  editName: string;
  editTags: string[];
  setEditName: (v: string) => void;
  setEditTags: (v: string[]) => void;
  setEditingId: (v: number | null) => void;
  onAdd: () => void;
  onEdit: (id: number) => void;
  onDelete: (id: number, name: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="bg-white border border-rose-100 rounded-2xl p-3.5 space-y-3">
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
            disabled={!newDish.trim() || newTags.length === 0}
            className="px-5 py-2.5 bg-rose-500 text-white rounded-xl font-medium disabled:opacity-40 shrink-0"
          >
            添加
          </button>
        </div>
        <TagPicker selected={newTags} onChange={setNewTags} />
      </div>
      {dishError && <p className="text-xs text-red-500 px-1">{dishError}</p>}

      <p className="text-xs text-gray-400 px-1">共 {dishes.length} 道 · 两人都能改</p>

      <div className="space-y-2">
        {dishes.map((d) => (
          <div
            key={d.id}
            className="bg-white border border-rose-100 rounded-xl px-3 py-2.5"
          >
            {editingId === d.id ? (
              <div className="space-y-3 py-1">
                <div className="flex gap-2">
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
                    disabled={editTags.length === 0}
                    className="text-rose-500 text-xs shrink-0 disabled:opacity-40"
                  >
                    保存
                  </button>
                  <button
                    onClick={() => setEditingId(null)}
                    className="text-gray-400 text-xs shrink-0"
                  >
                    取消
                  </button>
                </div>
                <TagPicker selected={editTags} onChange={setEditTags} />
              </div>
            ) : (
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-700">{d.name}</p>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {d.tags.map((t) => (
                      <span
                        key={t}
                        className="px-1.5 py-0.5 rounded-full text-[10px] bg-gray-100 text-gray-500"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => {
                    setEditingId(d.id);
                    setEditName(d.name);
                    setEditTags([...d.tags]);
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
              </div>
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
