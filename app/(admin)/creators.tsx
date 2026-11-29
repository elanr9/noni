import { useCallback, useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { router, Stack, useFocusEffect } from "expo-router";
import Animated, { FadeInDown, LinearTransition } from "react-native-reanimated";

import { InviteCreatorsSheet } from "../../components/admin/v2/review/InviteCreatorsSheet";
import { ErrorCard } from "../../components/admin/v2/review/ReviewStates";
import { Avatar, Button, Card, Icon, Press, Screen, SectionTitle, Seg, Skeleton, TextButton } from "../../components/v2";
import { toast } from "../../components/v2/Toast";
import { useAuth } from "../../lib/auth";
import {
  fetchCreatorLeaderboard,
  listApprovedCreators,
  listPendingCreatorInvites,
  resendInvite,
  type CreatorLeaderboardRow,
  type PendingCreatorInvite,
} from "../../lib/admin-api";
import { formatMetric } from "../../lib/analytics";
import { supabase } from "../../lib/supabase";
import { color, text } from "../../theme/v2";

type SortKey = "views" | "postsCompleted";

const ALL_SORTS: Array<{ key: SortKey; label: string }> = [
  { key: "views", label: "Views" },
  { key: "postsCompleted", label: "Posts" },
];

/** Handle + profile photo live outside the leaderboard query. */
type CreatorExtras = {
  handle: string | null;
  avatarUri: string | null;
};

async function fetchCreatorExtras(
  companyId: string,
): Promise<Map<string, CreatorExtras>> {
  const [{ data: profiles }, { data: accounts }] = await Promise.all([
    supabase
      .from("company_roster")
      .select("id, avatar_path")
      .eq("company_id", companyId)
      .or("member_role.eq.creator,can_create.eq.true"),
    supabase
      .from("creator_accounts")
      .select("creator_id, tiktok_handle, instagram_handle")
      .eq("company_id", companyId),
  ]);

  const avatarPaths = (profiles ?? [])
    .map((p) => p.avatar_path)
    .filter((path): path is string => path !== null);
  const signedByPath = new Map<string, string>();
  if (avatarPaths.length > 0) {
    const { data: signed } = await supabase.storage
      .from("avatars")
      .createSignedUrls(avatarPaths, 3600);
    for (const entry of signed ?? []) {
      if (entry.path !== null && entry.signedUrl) {
        signedByPath.set(entry.path, entry.signedUrl);
      }
    }
  }

  const handleByCreator = new Map<string, string>();
  for (const account of accounts ?? []) {
    const handle = account.tiktok_handle ?? account.instagram_handle;
    if (handle) handleByCreator.set(account.creator_id, handle);
  }

  const extras = new Map<string, CreatorExtras>();
  for (const p of profiles ?? []) {
    if (p.id === null) continue;
    extras.set(p.id, {
      handle: handleByCreator.get(p.id) ?? null,
      avatarUri:
        p.avatar_path !== null
          ? (signedByPath.get(p.avatar_path) ?? null)
          : null,
    });
  }
  return extras;
}

export default function CreatorsScreen() {
  const { profile, managerAccess, refreshManagerAccess } = useAuth();
  const [rows, setRows] = useState<CreatorLeaderboardRow[]>([]);
  const [extras, setExtras] = useState<Map<string, CreatorExtras>>(new Map());
  const [approvedIds, setApprovedIds] = useState<Set<string> | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("views");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invited, setInvited] = useState<PendingCreatorInvite[]>([]);
  const [resending, setResending] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!profile) return;
    try {
      const [next, approved] = await Promise.all([
        fetchCreatorLeaderboard(profile.active_company_id),
        listApprovedCreators(profile.active_company_id),
        refreshManagerAccess(),
      ]);
      setRows(next);
      setApprovedIds(new Set(approved.map((c) => c.id)));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    void listPendingCreatorInvites(profile.active_company_id).then(setInvited);
    // Handles and photos arrive after the roster; rows fall back gracefully.
    void fetchCreatorExtras(profile.active_company_id)
      .then(setExtras)
      .catch(() => undefined);
  }, [profile, refreshManagerAccess]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Only creators whose account passed review; the rest sit in the Review queue.
  const sorted = useMemo(
    () =>
      rows
        .filter((r) => approvedIds?.has(r.creatorId) ?? false)
        .sort((a, b) => b[sortKey] - a[sortKey]),
    [rows, approvedIds, sortKey],
  );
  const canInvite = managerAccess.inviteCreators;

  const resend = async (invite: PendingCreatorInvite) => {
    if (resending) return;
    setResending(invite.id);
    try {
      await resendInvite(invite.id);
      toast.success("Sent again");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not send. Try again.");
    } finally {
      setResending(null);
    }
  };
  const nothing = !loading && !failed && sorted.length === 0 && invited.length === 0;

  return (
    <Screen
      back
      title="Creators"
      right={canInvite ? <TextButton label="Invite" onPress={() => setInviteOpen(true)} /> : undefined}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
          />
        }
      >
        {!loading && sorted.length > 0 ? (
          <>
            <Text style={[text.meta, { marginBottom: 10 }]}>{`${sorted.length} approved`}</Text>
            <Seg<SortKey>
              style={{ marginBottom: 16 }}
              value={sortKey}
              onChange={setSortKey}
              options={ALL_SORTS}
            />
          </>
        ) : null}
        {loading ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} h={72} />)
        ) : failed && sorted.length === 0 ? (
          <ErrorCard onRetry={() => {
            setLoading(true);
            void load();
          }} />
        ) : nothing ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: 80 }}>
            <EmptySeats />
            <Text style={[text.card, { fontSize: 24, lineHeight: 30, marginTop: 24 }]}>No creators yet</Text>
            {canInvite ? (
              <View style={{ flexDirection: "row", width: 240, marginTop: 20 }}>
                <Button label="Invite a creator" icon="person_add" onPress={() => setInviteOpen(true)} />
              </View>
            ) : null}
          </View>
        ) : sorted.length === 0 ? null : (
          <Card pad={0} style={{ paddingHorizontal: 16 }}>
            {sorted.map((c, i) => {
              const extra = extras.get(c.creatorId);
              return (
                <Animated.View key={c.creatorId} entering={FadeInDown.duration(240).delay(Math.min(i, 8) * 30)} layout={LinearTransition.duration(240)}>
                  <Press
                    accessibilityRole="button"
                    accessibilityLabel={c.creatorName}
                    onPress={() =>
                      router.push({
                        pathname: "/(admin)/creator/[id]",
                        params: { id: c.creatorId },
                      })
                    }
                    style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: color.grey1 }}
                  >
                    <Avatar name={c.creatorName} photo={extra?.avatarUri ?? null} size={44} ring={false} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={text.row}>{c.creatorName}</Text>
                      <Text numberOfLines={1} style={text.meta}>
                        {[extra?.handle ? `@${extra.handle.replace(/^@/, "")}` : null, `${c.postsCompleted} ${c.postsCompleted === 1 ? "post" : "posts"}`, `${formatMetric(c.views)} views`].filter(Boolean).join(" · ")}
                      </Text>
                    </View>
                    <Icon name="chevron_right" size={20} color={color.grey3} />
                  </Press>
                </Animated.View>
              );
            })}
          </Card>
        )}
        {!loading && invited.length > 0 ? (
          <>
            <SectionTitle right={String(invited.length)}>Invited</SectionTitle>
            <Card pad={0} style={{ paddingHorizontal: 16 }}>
              {invited.map((inv, i) => (
                <Animated.View
                  key={inv.id}
                  entering={FadeInDown.duration(240).delay(Math.min(i, 8) * 30)}
                  layout={LinearTransition.duration(240)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: color.grey1 }}
                >
                  <Avatar name={inv.name ?? inv.email} size={44} ring={false} tone="grey" />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={text.row}>{inv.name ?? inv.email}</Text>
                    {inv.name ? <Text numberOfLines={1} style={text.meta}>{inv.email}</Text> : null}
                  </View>
                  {canInvite ? (
                    <Button pill variant="secondary" label={resending === inv.id ? "Sending" : "Resend"} disabled={resending !== null} onPress={() => void resend(inv)} />
                  ) : null}
                </Animated.View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
      <InviteCreatorsSheet open={inviteOpen} companyId={profile?.active_company_id} onClose={() => setInviteOpen(false)} onSent={() => void load()} />
    </Screen>
  );
}

/** Three empty seats, the middle one forward: who will sit here is not known yet. */
function EmptySeats() {
  const seat = (size: number, z: number) => (
    <View
      style={{ width: size, height: size, borderRadius: size / 2, marginHorizontal: -10, zIndex: z, backgroundColor: color.grey2, borderWidth: 4, borderColor: color.bg, alignItems: "center", justifyContent: "center" }}
    >
      <Icon name="person" size={size * 0.5} color={color.grey3} style={{ width: size * 0.6, height: size * 0.6, lineHeight: size * 0.6 }} />
    </View>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {seat(64, 0)}
      {seat(88, 1)}
      {seat(64, 0)}
    </View>
  );
}
