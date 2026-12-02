import 'dotenv/config';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './typeorm.config.js';

export const AppDataSource = new DataSource(buildDataSourceOptions());
