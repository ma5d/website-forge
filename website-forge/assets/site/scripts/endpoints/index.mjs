import {listProjects} from './project-management/projects.mjs';
import {listReports, createReport} from './project-management/reports.mjs';

export const endpoints = {
  'demo.projects.list': listProjects,
  'demo.reports.list': listReports,
  'demo.reports.create': createReport,
};
