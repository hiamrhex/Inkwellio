CREATE TABLE "post_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"author_user_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "post_comments_body_check" CHECK (char_length(trim("post_comments"."body")) BETWEEN 1 AND 2000)
);
--> statement-breakpoint
CREATE TABLE "publication_follows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"follower_user_id" uuid NOT NULL,
	"publication_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "publication_follows_unique" UNIQUE("follower_user_id","publication_id")
);
--> statement-breakpoint
CREATE TABLE "reader_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"topic_slugs" text[] DEFAULT '{}' NOT NULL,
	"default_tab" text DEFAULT 'for_you' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reader_preferences_default_tab_check" CHECK ("reader_preferences"."default_tab" IN ('for_you', 'following', 'latest')),
	CONSTRAINT "reader_preferences_topic_count_check" CHECK (cardinality("reader_preferences"."topic_slugs") <= 12)
);
--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "visibility" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "default_visibility" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_comments" ADD CONSTRAINT "post_comments_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_follows" ADD CONSTRAINT "publication_follows_follower_user_id_users_id_fk" FOREIGN KEY ("follower_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_follows" ADD CONSTRAINT "publication_follows_publication_id_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reader_preferences" ADD CONSTRAINT "reader_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_comments_post_created_idx" ON "post_comments" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "post_comments_author_idx" ON "post_comments" USING btree ("author_user_id");--> statement-breakpoint
CREATE INDEX "publication_follows_user_idx" ON "publication_follows" USING btree ("follower_user_id");--> statement-breakpoint
CREATE INDEX "publication_follows_publication_idx" ON "publication_follows" USING btree ("publication_id");--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_visibility_check" CHECK ("posts"."visibility" IN ('public', 'followers_only'));--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_default_visibility_check" CHECK ("publications"."default_visibility" IN ('public', 'followers_only'));