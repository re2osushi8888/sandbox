import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { FriendLink, OwnerPlace, PlaceList, Question } from "../../shared/types";
import { ownerApi } from "../lib/api";

export interface Resource<T> {
  data?: T;
  error?: unknown;
  loading: boolean;
  reload: () => void;
  mutate: (fn: (data: T) => T) => void;
}

function useResource<T>(fetcher: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: true });
  const fetchRef = useRef(fetcher);
  const seq = useRef(0);
  const inFlight = useRef(false);
  const reload = useCallback(() => {
    const mine = ++seq.current; // 前の取得が返ってきても、捨てる
    inFlight.current = true;
    setState((s) => ({ data: s.data, loading: true }));
    fetchRef.current().then(
      (data) => {
        if (mine !== seq.current) return;
        inFlight.current = false;
        setState({ data, loading: false });
      },
      (error: unknown) => {
        if (mine !== seq.current) return;
        inFlight.current = false;
        setState((s) => ({ data: s.data, error, loading: false }));
      },
    );
  }, []);
  useEffect(reload, [reload]);
  const mutate = useCallback(
    (fn: (data: T) => T) => {
      setState((s) => (s.data === undefined ? s : { ...s, data: fn(s.data) }));
      // 取得の最中なら、その結果はこの変更より前の状態かもしれない。捨てて、変更のあとに取り直す
      if (inFlight.current) reload();
    },
    [reload],
  );
  return { ...state, reload, mutate };
}

interface OwnerStore {
  places: Resource<OwnerPlace[]>;
  lists: Resource<PlaceList[]>;
  friends: Resource<FriendLink[]>;
  questions: Resource<Question[]>;
  /** 保存・削除の結果を、取り直さずに一覧へ反映する */
  upsertPlace: (place: OwnerPlace) => void;
  removePlace: (id: string) => void;
}

const Ctx = createContext<OwnerStore | null>(null);
export const useOwner = () => useContext(Ctx)!;

export function OwnerProvider({ children }: { children: ReactNode }) {
  const places = useResource(() => ownerApi.places());
  const lists = useResource(() => ownerApi.lists());
  const friends = useResource(() => ownerApi.friends());
  const questions = useResource(() => ownerApi.questions());

  // 別のアプリから戻ったとき、友達の回答で増えた分を取り込む
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState !== "visible") return;
      places.reload();
      lists.reload();
      questions.reload();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [places, lists, questions]);

  const upsertPlace = useCallback(
    (place: OwnerPlace) =>
      places.mutate((list) => {
        const sameId = list.some((p) => p.id === place.id);
        return sameId ? list.map((p) => (p.id === place.id ? place : p)) : [place, ...list];
      }),
    [places.mutate],
  );
  const removePlace = useCallback((id: string) => places.mutate((list) => list.filter((p) => p.id !== id)), [places.mutate]);

  return <Ctx.Provider value={{ places, lists, friends, questions, upsertPlace, removePlace }}>{children}</Ctx.Provider>;
}
