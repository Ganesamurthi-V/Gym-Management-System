import { apiClient } from './client';
import { parseApiError } from './error-handler';

export type Gym = {
  id: string;
  name: string;
  created_at: string;
  is_active: boolean;
  memberCount: number;
  owner?: { email: string };
};

type GymRow = Omit<Gym, 'memberCount'> & {
  members?: { count: number }[];
  memberships?: { count: number }[];
};

export type GymDetail = {
  gym: {
    id: string;
    name: string;
    owner_id: string;
    created_at: string;
    is_active: boolean;
    subscription_status?: string;
    plan_type?: string;
    trial_ends_at?: string;
    subscription_ends_at?: string;
    onboarding_data?: { heardFrom?: string; mainGoal?: string } | null;
  };
  owner: {
    email?: string;
    created_at?: string;
    last_sign_in_at?: string;
    last_open_at?: string | null;
    email_confirmed_at?: string | null;
  } | null;
};

export async function fetchGyms(): Promise<Gym[]> {
  try {
    // The API returns PostgREST count embeds (members: [{ count }]), not a flat memberCount.
    const { data } = await apiClient.get<GymRow[]>('/api/gyms');
    return data.map(({ members, memberships: _memberships, ...gym }) => ({ ...gym, memberCount: members?.[0]?.count ?? 0 }));
  } catch (error) {
    throw new Error(parseApiError(error));
  }
}

export async function fetchGymDetail(gymId: string): Promise<GymDetail> {
  try {
    const { data } = await apiClient.get<GymDetail>(`/api/gyms/${gymId}`);
    return data;
  } catch (error) {
    throw new Error(parseApiError(error));
  }
}

export async function toggleGymStatus(gymId: string, isActive: boolean): Promise<void> {
  try {
    await apiClient.patch(`/api/gyms/${gymId}/status`, { is_active: isActive });
  } catch (error) {
    throw new Error(parseApiError(error));
  }
}

export async function resetGymPassword(userId: string, newPassword: string): Promise<void> {
  try {
    await apiClient.post('/api/gyms/reset-password', { userId, password: newPassword });
  } catch (error) {
    throw new Error(parseApiError(error));
  }
}

// Subscription management is handled by the functions in subscription.api.ts,
// which target the live /api/admin/gyms/[id]/subscription/* routes.
