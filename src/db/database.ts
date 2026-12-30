import {env} from "../env.ts";
import {createPool, drizzle} from "drizzle-orm/postgres";
import { relations } from "./schema/index.ts";


const databaseUrl = env.DATABASE_URL;
const pool = createPool(databaseUrl);

const db = drizzle({
    client: pool,
    relations: relations,
});

async function closeDb() {
    return pool.end();
}

export {
    db,
    pool,
    closeDb
}