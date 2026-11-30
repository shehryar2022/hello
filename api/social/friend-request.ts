import { handleFriendRequest } from '../../server/socialHandlers';
import type { ApiRequest, ApiResponse } from '../../server/httpHelpers';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleFriendRequest(req, res);
}
