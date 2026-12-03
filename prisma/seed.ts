import { db, ensureSeeded } from "../lib/db";

ensureSeeded().finally(() => db.$disconnect());
