import {requireCondition} from '../../lib/errors.mjs';

export async function listProjects(client, {search, cursor, pageSize = 20} = {}) {
  requireCondition(Number.isInteger(pageSize) && pageSize > 0 && pageSize <= 100, 'INVALID_INPUT');
  const result = await client.request({
    id: 'demo.projects.list', effect: 'read', auth: 'browser', method: 'GET',
    path: '/api/projects', query: {search, cursor, pageSize},
  });
  requireCondition(result?.code === 0, 'BUSINESS_ERROR');
  const data = result.data;
  requireCondition(Array.isArray(data?.items) && data.items.every(item => item?.id != null && typeof item.name === 'string'), 'INVALID_RESPONSE');
  requireCondition(data.nextCursor == null || typeof data.nextCursor === 'string', 'INVALID_RESPONSE');
  return {items: data.items.map(({id, name}) => ({id, name})), nextCursor: data.nextCursor ?? null};
}
