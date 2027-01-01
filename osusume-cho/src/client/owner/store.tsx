import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import type { FriendLink, OwnerPlace, PlaceList, Question } from "../../shared/types";
import { friendsOptions, listsOptions, ownerKeys, patchData, placesOptions, questionsOptions, upsertIn } from "../lib/queries";
import { useSession } from "./session";

// 持ち主のデータ。取得・保持は TanStack Query（lib/queries.ts）。ここは、鍵に userId を付けて読む入口

const useUid = () => useSession().me.id;

/** 最初に4つとも取りに行く。描画は読む側の仕事なので、ここは再描画しない */
export function OwnerProvider({ children }: { children: ReactNode }) {
  const uid = useUid();
  const quiet = { notifyOnChangeProps: [] as never[] };
  useQuery({ ...placesOptions(uid), ...quiet });
  useQuery({ ...listsOptions(uid), ...quiet });
  useQuery({ ...friendsOptions(uid), ...quiet });
  useQuery({ ...questionsOptions(uid), ...quiet });
  return children;
}

// 読む側は、マウントしただけでは取り直さない（開くたびの通信を避ける。戻ったときの取り直しは、上の OwnerProvider が受ける）。
// select には、変わらない関数を渡す（中身が同じなら同じ参照のまま返り、再描画されない）
export function usePlaces<T = OwnerPlace[]>(select?: (places: OwnerPlace[]) => T) {
  return useQuery({ ...placesOptions(useUid()), select, refetchOnMount: false });
}
export function useLists<T = PlaceList[]>(select?: (lists: PlaceList[]) => T) {
  return useQuery({ ...listsOptions(useUid()), select, refetchOnMount: false });
}
export function useFriends<T = FriendLink[]>(select?: (friends: FriendLink[]) => T) {
  return useQuery({ ...friendsOptions(useUid()), select, refetchOnMount: false });
}
export function useQuestions<T = Question[]>(select?: (questions: Question[]) => T) {
  return useQuery({ ...questionsOptions(useUid()), select, refetchOnMount: false });
}

/** 保存・削除の結果を、取り直さずに一覧へ反映する */
export function useOwnerActions() {
  const client = useQueryClient();
  const uid = useUid();
  return useMemo(
    () => ({
      upsertPlace: (place: OwnerPlace) => patchData<OwnerPlace[]>(client, ownerKeys.places(uid), (all) => upsertIn(all, place)),
      removePlace: (id: string) => patchData<OwnerPlace[]>(client, ownerKeys.places(uid), (all) => all.filter((p) => p.id !== id)),
      changeLists: (change: (all: PlaceList[]) => PlaceList[]) => patchData(client, ownerKeys.lists(uid), change),
      changeFriends: (change: (all: FriendLink[]) => FriendLink[]) => patchData(client, ownerKeys.friends(uid), change),
      changeQuestions: (change: (all: Question[]) => Question[]) => patchData(client, ownerKeys.questions(uid), change),
      /** 「行きたい」に戻すと、サーバーがリストから外す。取り直して合わせる */
      refetchLists: () => void client.invalidateQueries({ queryKey: ownerKeys.lists(uid), exact: true }),
    }),
    [client, uid],
  );
}
