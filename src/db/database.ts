import {env} from "../env.ts";
import { drizzle } from "drizzle-orm/postgres";
import { relations } from "./schema/index.ts";

const databaseUrl = env.DATABASE_URL;

const db = drizzle(databaseUrl, {
    relations: relations,
});

export {
    db
}