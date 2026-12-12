import {defineConfig} from '@playwright/test';
import './scripts/config';
export default defineConfig({testDir:'./e2e',workers:1,fullyParallel:false,timeout:60000,use:{baseURL:process.env.APP_ORIGIN??'http://localhost:3000',browserName:'chromium',trace:'retain-on-failure'},reporter:'list'});
