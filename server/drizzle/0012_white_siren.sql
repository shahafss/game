ALTER TABLE "run_claims" ADD COLUMN "piece" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "run_claims" DROP CONSTRAINT "run_claims_pkey";
--> statement-breakpoint
ALTER TABLE "run_claims" ADD CONSTRAINT "run_claims_pkey" PRIMARY KEY("run_id","kind","claim_key","piece");