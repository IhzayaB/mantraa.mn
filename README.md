This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Database Backup and Recovery (Neon/Postgres)

This project includes safe backup/restore scripts for accidental delete scenarios.

### Prerequisites

- `DATABASE_URL` is set to your Neon Postgres connection string
- `pg_dump`, `pg_restore`, and `psql` are installed locally

### Create backup

```bash
npm run db:backup
```

Optional retention cleanup:

```bash
BACKUP_RETENTION_DAYS=14 npm run db:backup
```

Backups are written to `backups/db/backup-YYYYMMDD-HHMMSS.dump`.

### Restore backup

```bash
RESTORE_CONFIRM=YES npm run db:restore -- backups/db/backup-YYYYMMDD-HHMMSS.dump
```

Restore requires explicit confirmation via `RESTORE_CONFIRM=YES`.

### Migrate soft-delete protection

```bash
npm run db:migrate
```

This applies the migration that adds `products.deleted_at` and keeps deleted products recoverable.

### Recover a soft-deleted product only

```bash
psql "$DATABASE_URL" -v product_id='YOUR_PRODUCT_ID' -f scripts/db-recover-soft-deleted-product.sql
```

You can also restore from API:

```bash
POST /api/admin/products/:id/restore
```

## Product image guidelines

- Recommended aspect ratio: `3:4` (portrait)
- Recommended size: `1200×1600` px (or other `3:4` multiples)
- Upload pipeline keeps max size at `1200×1600` and converts to WebP
- Storefront product images use contain-fit to avoid cropping important parts
