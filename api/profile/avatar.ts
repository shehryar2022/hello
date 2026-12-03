import { handleUpsertAvatar } from '../../server/avatarRoutes.js';
import {
  applyCorsHeaders,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/httpHelpers.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '512kb',
    },
  },
};

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    await handleUpsertAvatar(req, res);
  } catch (err) {
    console.error('[api/profile/avatar] Unhandled exception:', err);
    if (!res.headersSent && !res.writableEnded) {
      applyCorsHeaders(req, res);
      sendJson(res, 500, {
        ok: false,
        code: 'AVATAR_UNHANDLED_ERROR',
        error: 'Avatar service encountered an unexpected server error.',
      });
    }
  }
}
