DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = '"user_group"'::regclass
            AND contype = 'p'
    ) THEN
        ALTER TABLE "user_group" ADD PRIMARY KEY ("userId","groupId");
    end IF;
END $$;