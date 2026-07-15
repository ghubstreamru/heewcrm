export async function withTransaction(db, operation) {
  await db.exec('BEGIN IMMEDIATE');
  try {
    const result = await operation(db);
    await db.exec('COMMIT');
    return result;
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
}
