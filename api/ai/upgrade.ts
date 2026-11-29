import { handleAiUpgrade } from '../../server/aiHandlers';
import type { ApiRequest, ApiResponse } from '../../server/httpHelpers';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAiUpgrade(req, res);
}
