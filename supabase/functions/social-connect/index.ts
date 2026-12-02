import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleCors, jsonResponse } from '../_shared/wp8.ts';

type Body = {
  action:
    | 'status'
    | 'connect_url'
    | 'disconnect'
    | 'team_status'
    | 'cleanup_profiles';
  creator_id?: string;
  /** connect_url: just this account. */
  platform?: string;
};

const ACTIONS: Body['action'][] = [
  'status',
  'connect_url',
  'disconnect',
  'team_status',
  'cleanup_profiles',
];

function uploadPostKey(): string {
  const key = Deno.env.get('UPLOAD_POST_API_KEY');
  if (!key) throw new Error('UPLOAD_POST_API_KEY missing');
  return key;
}

function profileUsernameFor(userId: string): string {
  return `c_${userId.replaceAll('-', '').slice(0, 20)}`;
}

async function uploadPostProfileExists(
  apiKey: string,
  username: string,
): Promise<boolean> {
  const listRes = await fetch(
    'https://api.upload-post.com/api/uploadposts/users',
    { headers: { Authorization: `Apikey ${apiKey}` } },
  );
  if (!listRes.ok) return false;
  const listJson = (await listRes.json()) as {
    profiles?: Array<{ username: string }>;
  };
  return (listJson.profiles ?? []).some((p) => p.username === username);
}

async function ensureUploadPostProfile(
  apiKey: string,
  admin: ReturnType<typeof createClient>,
  userId: string,
  existing: string | null,
): Promise<string> {
  if (existing) return existing;
  const username = profileUsernameFor(userId);
  // Reuse a profile that already exists on Upload-Post (e.g. a previous
  // attempt created it but the database write failed) before creating one,
  // since creation counts against the plan's profile limit.
  const alreadyExists = await uploadPostProfileExists(apiKey, username);
  if (!alreadyExists) {
    const createRes = await fetch(
      'https://api.upload-post.com/api/uploadposts/users',
      {
        method: 'POST',
        headers: {
          Authorization: `Apikey ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ username }),
      },
    );
    if (!createRes.ok && createRes.status !== 409) {
      const detail = (await createRes.json().catch(() => null)) as {
        error_code?: string;
        message?: string;
      } | null;
      if (detail?.error_code === 'PROFILE_LIMIT_REACHED') {
        throw new Error(
          'The Upload Post account has reached its profile limit. Ask your admin to upgrade the Upload Post plan or remove unused profiles, then try again.',
        );
      }
      throw new Error(
        detail?.message ??
          `could not create upload-post profile: ${JSON.stringify(detail)}`,
      );
    }
  }
  const { error } = await admin
    .from('profiles')
    .update({ upload_post_profile: username })
    .eq('id', userId);
  if (error) throw error;
  return username;
}

async function fetchSocialAccounts(
  apiKey: string,
  profileUser: string,
): Promise<Record<string, unknown>> {
  const listRes = await fetch(
    'https://api.upload-post.com/api/uploadposts/users',
    { headers: { Authorization: `Apikey ${apiKey}` } },
  );
  const listJson = (await listRes.json()) as {
    profiles?: Array<{
      username: string;
      social_accounts?: Record<string, unknown>;
    }>;
  };
  const profile = (listJson.profiles ?? []).find(
    (p) => p.username === profileUser,
  );
  return profile?.social_accounts ?? {};
}

Deno.serve(async (req) => {
  const preflight = handleCors(req);
  if (preflight) return preflight;
  try {
    const body = (await req.json().catch(() => null)) as Body | null;
    if (!body?.action || !ACTIONS.includes(body.action)) {
      return jsonResponse(
        { error: `expected { action: ${ACTIONS.join('|')} }` },
        400,
      );
    }

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const authHeader = req.headers.get('Authorization') ?? '';

    // Maintenance: delete Upload-Post profiles that belong to no current
    // profile row, freeing plan slots. Manager or platform admin only,
    // then a create+delete probe proves new profiles can be made again.
    if (body.action === 'cleanup_profiles') {
      const { data: opsUser } = await admin.auth.getUser(
        authHeader.replace('Bearer ', ''),
      );
      const { data: opsProfile } = opsUser?.user
        ? await admin
            .from('profiles')
            .select('role')
            .eq('id', opsUser.user.id)
            .maybeSingle()
        : { data: null };
      if (
        !opsProfile ||
        !['admin', 'company_admin', 'campaign_manager'].includes(
          opsProfile.role as string,
        )
      ) {
        return jsonResponse({ error: 'forbidden' }, 403);
      }
      const apiKey = uploadPostKey();
      const listRes = await fetch(
        'https://api.upload-post.com/api/uploadposts/users',
        { headers: { Authorization: `Apikey ${apiKey}` } },
      );
      const listJson = (await listRes.json()) as {
        profiles?: Array<{ username: string }>;
      };
      const existing = (listJson.profiles ?? []).map((p) => p.username);
      const { data: rows } = await admin
        .from('profiles')
        .select('id, upload_post_profile');
      const valid = new Set<string>();
      for (const row of rows ?? []) {
        if (row.upload_post_profile) valid.add(row.upload_post_profile as string);
        valid.add(profileUsernameFor(row.id as string));
      }
      const deleted: string[] = [];
      const failed: Array<{ username: string; detail: string }> = [];
      for (const username of existing) {
        if (valid.has(username)) continue;
        const delRes = await fetch(
          'https://api.upload-post.com/api/uploadposts/users',
          {
            method: 'DELETE',
            headers: {
              Authorization: `Apikey ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ username }),
          },
        );
        if (delRes.ok) deleted.push(username);
        else failed.push({ username, detail: await delRes.text() });
      }
      const probeName = `c_probe${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const probeRes = await fetch(
        'https://api.upload-post.com/api/uploadposts/users',
        {
          method: 'POST',
          headers: {
            Authorization: `Apikey ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ username: probeName }),
        },
      );
      const probeDetail = await probeRes.text();
      if (probeRes.ok) {
        await fetch('https://api.upload-post.com/api/uploadposts/users', {
          method: 'DELETE',
          headers: {
            Authorization: `Apikey ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ username: probeName }),
        });
      }
      return jsonResponse({
        existing,
        deleted,
        failed,
        probe_create_ok: probeRes.ok,
        probe_detail: probeRes.ok ? null : probeDetail,
      });
    }
    const { data: userData } = await admin.auth.getUser(
      authHeader.replace('Bearer ', ''),
    );
    if (!userData?.user) return jsonResponse({ error: 'unauthorized' }, 401);

    const { data: caller } = await admin
      .from('profiles')
      .select('id, active_company_id, role, upload_post_profile, full_name')
      .eq('id', userData.user.id)
      .maybeSingle();
    if (!caller) return jsonResponse({ error: 'forbidden' }, 403);
    // Platform admin and company admin inherit campaign manager powers.
    const isManager =
      caller.role === 'campaign_manager' ||
      caller.role === 'admin' ||
      caller.role === 'company_admin';

    const apiKey = uploadPostKey();

    if (body.action === 'team_status') {
      if (!isManager) {
        return jsonResponse({ error: 'forbidden' }, 403);
      }
      const { data: creators } = await admin
        .from('company_roster')
        .select('id, full_name, member_role, upload_post_profile')
        .eq('company_id', caller.active_company_id)
        .or('member_role.eq.creator,can_create.eq.true')
        .order('full_name');

      const members = [];
      for (const c of creators ?? []) {
        const social_accounts = c.upload_post_profile
          ? await fetchSocialAccounts(apiKey, c.upload_post_profile)
          : {};
        members.push({
          id: c.id,
          full_name: c.full_name,
          profile: c.upload_post_profile,
          social_accounts,
        });
      }
      return jsonResponse({ members });
    }

    // Creators manage their own accounts. Admins may inspect a creator via creator_id.
    let targetId = caller.id;
    if (isManager && body.creator_id) {
      const { data: target } = await admin
        .from('company_roster')
        .select('id, upload_post_profile')
        .eq('id', body.creator_id)
        .eq('company_id', caller.active_company_id)
        .maybeSingle();
      if (!target) {
        return jsonResponse({ error: 'creator not found' }, 404);
      }
      targetId = target.id;
    } else if (
      isManager &&
      (body.action === 'connect_url' || body.action === 'disconnect')
    ) {
      // Dual-role admins (can_create) connect their own socials like creators.
      const { data: self } = await admin
        .from('profiles')
        .select('can_create')
        .eq('id', caller.id)
        .maybeSingle();
      if (!self?.can_create) {
        return jsonResponse(
          {
            error:
              'Creators connect their own socials. Open team status to see who is linked.',
          },
          400,
        );
      }
    } else if (caller.role !== 'creator' && !isManager) {
      return jsonResponse({ error: 'forbidden' }, 403);
    }

    const { data: target } = await admin
      .from('profiles')
      .select('id, upload_post_profile, full_name')
      .eq('id', targetId)
      .single();

    if (body.action === 'status') {
      if (!target.upload_post_profile) {
        return jsonResponse({
          profile: null,
          social_accounts: {},
          full_name: target.full_name,
        });
      }
      const social_accounts = await fetchSocialAccounts(
        apiKey,
        target.upload_post_profile,
      );
      return jsonResponse({
        profile: target.upload_post_profile,
        social_accounts,
        full_name: target.full_name,
      });
    }

    // connect_url / disconnect — creator, or dual admin acting on self
    const { data: selfRow } = await admin
      .from('profiles')
      .select('can_create')
      .eq('id', caller.id)
      .maybeSingle();
    const dualAdmin = isManager && selfRow?.can_create === true;
    if (
      !(caller.role === 'creator' || dualAdmin) ||
      targetId !== caller.id
    ) {
      return jsonResponse({ error: 'only the creator can manage their socials' }, 403);
    }

    // Upload-Post has no per-platform unlink endpoint, so disconnecting
    // deletes the whole profile (and its social connections). The next
    // connect_url call recreates a fresh profile under the same username.
    if (body.action === 'disconnect') {
      if (target.upload_post_profile) {
        const delRes = await fetch(
          'https://api.upload-post.com/api/uploadposts/users',
          {
            method: 'DELETE',
            headers: {
              Authorization: `Apikey ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ username: target.upload_post_profile }),
          },
        );
        if (!delRes.ok && delRes.status !== 404) {
          return jsonResponse(
            { error: 'could not unlink accounts', detail: await delRes.text() },
            502,
          );
        }
      }
      const { error } = await admin
        .from('profiles')
        .update({ upload_post_profile: null })
        .eq('id', caller.id);
      if (error) throw error;
      return jsonResponse({ profile: null, social_accounts: {} });
    }

    const profileUser = await ensureUploadPostProfile(
      apiKey,
      admin,
      caller.id,
      target.upload_post_profile,
    );

    const one =
      body.platform === 'tiktok' || body.platform === 'instagram'
        ? body.platform
        : null;
    const jwtRes = await fetch(
      'https://api.upload-post.com/api/uploadposts/users/generate-jwt',
      {
        method: 'POST',
        headers: {
          Authorization: `Apikey ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          username: profileUser,
          // One platform when the app asks for it (a Connect button per account).
          platforms: one ? [one] : ['tiktok', 'instagram'],
          show_calendar: false,
          // Back to the app when they finish (the app also closes the page once the account shows linked).
          redirect_url: 'noni://social-connected',
          redirect_button_text: 'Back to Noni',
          connect_theme: 'light',
          connect_title: one ? `Connect ${one === 'tiktok' ? 'TikTok' : 'Instagram'}` : 'Connect your accounts',
          connect_description: one
            ? 'Approved posts publish to this account.'
            : 'Link TikTok and Instagram so approved content can post to your accounts.',
        }),
      },
    );
    const jwtJson = (await jwtRes.json()) as {
      success?: boolean;
      access_url?: string;
      message?: string;
    };
    if (!jwtRes.ok || !jwtJson.access_url) {
      return jsonResponse(
        { error: 'could not generate connect url', detail: jwtJson },
        502,
      );
    }
    return jsonResponse({
      profile: profileUser,
      access_url: jwtJson.access_url,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonResponse({ error: message }, 500);
  }
});
