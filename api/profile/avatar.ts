import { handleUpsertAvatar } from '../../server/avatarRoutes';
import type { ApiRequest, ApiResponse } from '../../server/httpHelpers';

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
