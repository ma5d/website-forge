import {listProjects} from '../endpoints/project-management/projects.mjs';
import {listReports, createReport} from '../endpoints/project-management/reports.mjs';
import {requireCondition} from '../lib/errors.mjs';

export async function ensureReport(client, {projectName, reportName, maxPages = 10}) {
  requireCondition(typeof projectName === 'string' && projectName.length && typeof reportName === 'string' && reportName.length, 'INVALID_INPUT');
  requireCondition(Number.isInteger(maxPages) && maxPages > 0 && maxPages <= 100, 'INVALID_INPUT');
  const matches = new Map();
  const cursors = new Set();
  let cursor;
  for (let page = 0; page < maxPages; page++) {
    const result = await listProjects(client, {search: projectName, cursor});
    for (const project of result.items) {
      if (project.name === projectName) matches.set(project.id, project);
    }
    cursor = result.nextCursor;
    if (cursor === null || cursor === '') break;
    requireCondition(!cursors.has(cursor), 'REPEATED_CURSOR');
    cursors.add(cursor);
    requireCondition(page + 1 < maxPages, 'PAGE_LIMIT_REACHED');
  }
  requireCondition(matches.size > 0, 'PROJECT_NOT_FOUND');
  requireCondition(matches.size === 1, 'PROJECT_AMBIGUOUS');
  const [projectId] = matches.keys();
  const reports = await listReports(client, {projectId, name: reportName});
  const existing = reports.filter(report => report.projectId === projectId && report.name === reportName);
  requireCondition(existing.length <= 1, 'REPORT_AMBIGUOUS');
  if (existing.length === 1) return {action: 'reused', report: existing[0]};
  const report = await createReport(client, {projectId, name: reportName});
  return {action: 'created', report};
}
