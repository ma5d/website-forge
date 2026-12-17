import {requireCondition} from '../../lib/errors.mjs';

function reportFields(report) {
  requireCondition(report?.id != null && typeof report.name === 'string' && report.projectId != null, 'INVALID_RESPONSE');
  return {id: report.id, name: report.name, projectId: report.projectId};
}

export async function listReports(client, {projectId, name}) {
  requireCondition(projectId != null && typeof name === 'string' && name.length, 'INVALID_INPUT');
  const result = await client.request({
    id: 'demo.reports.list', effect: 'read', auth: 'browser', method: 'GET',
    path: '/api/reports', query: {projectId, name},
  });
  requireCondition(result?.code === 0, 'BUSINESS_ERROR');
  requireCondition(Array.isArray(result.data?.items), 'INVALID_RESPONSE');
  return result.data.items.map(reportFields);
}

export async function createReport(client, {projectId, name}) {
  requireCondition(projectId != null && typeof name === 'string' && name.length, 'INVALID_INPUT');
  const result = await client.request({
    id: 'demo.reports.create', effect: 'write', auth: 'browser', method: 'POST',
    path: '/api/reports', body: {projectId, name},
  });
  requireCondition(result?.code === 0, 'BUSINESS_ERROR');
  const report = reportFields(result.data);
  requireCondition(report.projectId === projectId && report.name === name, 'WRITE_RESULT_UNKNOWN');
  return report;
}
