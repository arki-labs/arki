import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

/** The app's Postgres database, through Drizzle. The pool reads PGHOST, PGUSER and the other standard variables. */
export const database = drizzle({ client: new Pool() });
