export type SqlValue = string | number | null;

export interface SqlExecutor {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlValue[]): Promise<void>;
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  get<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
}

/**
 * The smallest SQL surface the local store needs. expo-sqlite implements it on
 * device and on web; tests run the exact same queries on Node's built-in SQLite.
 */
export interface SqlDriver extends SqlExecutor {
  /**
   * Runs `task` atomically. Use only the `tx` handle inside the task: other
   * calls on the driver wait until the transaction has finished.
   */
  transaction(task: (tx: SqlExecutor) => Promise<void>): Promise<void>;
}
