import {defineConfig} from '@playwright/test';
import base from './playwright.config';
const servers=Array.isArray(base.webServer)?base.webServer:[base.webServer];
const portal=servers.find(server=>server?.url?.includes('4174'));
const runtime=process.env.QA_PORTAL_RUNTIME;
if(!runtime||!portal)throw new Error('Provide QA_PORTAL_RUNTIME with the pinned portal');
export default defineConfig({...base,webServer:[{...portal,cwd:runtime,command:'node build/index.js'}]});
