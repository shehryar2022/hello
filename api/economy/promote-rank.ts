import { handlePromoteRank } from '../../server/economyHandlers';
import type { ApiRequest, ApiResponse } from '../../server/httpHelpers';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handlePromoteRank(req, res);
}
