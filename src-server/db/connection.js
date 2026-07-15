import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

export function openDatabase(filename = './database.sqlite') {
  return open({
    filename,
    driver: sqlite3.Database
  });
}
