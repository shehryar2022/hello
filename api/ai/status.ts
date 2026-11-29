import { handleAiStatus } from '../../server/aiHandlers';
import type { ApiRequest, ApiResponse } from '../../server/httpHelpers';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleAiStatus(req, res);
}
