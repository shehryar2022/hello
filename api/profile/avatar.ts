import { handleUpsertAvatar } from '../../server/avatarRoutes.js';
import type { ApiRequest, ApiResponse } from '../../server/httpHelpers.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '512kb',
    },
  },
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  await handleUpsertAvatar(req, res);
}
