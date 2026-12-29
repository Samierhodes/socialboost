# SocialBoost

SocialBoost is a full-stack starter for a public business-discovery website and owner workspace. It starts with **no demo account and no fake business records**. Visitors can browse the public website and directory; business owners create their own account, add a profile, list products or services, publish SocialBoost promotions and review real interaction counts.

## Run locally

Requirements: Node.js 22+.

```bash
npm start
```

Open <http://localhost:3000>, choose **Create your business profile**, then register with your own email and password. On first launch the directory is empty until real businesses are added.

The app creates `data/socialboost.sqlite` automatically. Older prototype demo rows are removed on startup. To reset a local install, stop the server and delete that SQLite file.

## Included

- Public marketing homepage, business discovery, category/location search and responsive mobile navigation
- Visitor favourites saved in the browser; signed-in favourites saved in SQLite
- Public business and product/service detail views with contact enquiries
- Real account sign-up/sign-in, hashed passwords and HTTP-only session cookies
- Business profile creation/editing, product listings and customer enquiries
- SocialBoost promotion drafts/publishing, public promoted feed and click/impression/enquiry tracking
- Owner dashboard and last-seven-day performance summaries based on recorded activity
- Local business photography bundled with the app; profile and product image URLs can also be provided
- Basic validation, login throttling, interaction rate limiting, request-size limit and security headers

## Not yet production-connected

- This app is not deployed to a public domain. Hosting, DNS, HTTPS, backups and production operations still need to be configured.
- Social channels (YouTube, Instagram, Facebook Pages, TikTok and Pinterest), WhatsApp, Meta Marketing API and Google Ads API are setup placeholders. OAuth apps, approved scopes, credential storage, provider review and live API calls are not included.
- Publishing creates a promotion in the SocialBoost discovery feed only. It does not buy or deliver ads through Meta or Google.
- Image upload/storage, payment processing, email verification, password recovery, moderation, privacy/consent workflows and production monitoring are not included.
- The local SQLite/session setup is a starter for one server instance, not a production multi-instance deployment. Before going live, move to managed infrastructure, configure secure session/CSRF controls for the deployment, and complete provider-specific compliance work.

## Main routes

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| POST | `/api/signup` | Create a real account |
| POST | `/api/login` | Create a session |
| POST | `/api/logout` | End a session |
| GET | `/api/me` | Current user |
| GET | `/api/businesses` | Public business directory/search |
| GET | `/api/businesses/:id` | Public business and product details |
| GET | `/api/discover-promotions` | Published SocialBoost promotions |
| POST | `/api/enquiries` | Public customer enquiry |
| POST | `/api/events` | Public impression/click tracking |
| GET | `/api/dashboard` | Owner dashboard and totals |
| POST | `/api/businesses` | Create a business profile |
| PATCH | `/api/businesses/:id` | Update an owned profile |
| GET | `/api/products?businessId=...` | List an owned profile's products |
| POST | `/api/products` | Add a product or service |
| GET | `/api/promotions` | List owned promotions |
| POST | `/api/promotions` | Create a draft or published promotion |
| PATCH | `/api/promotions/:id` | Change a promotion's status |
| POST | `/api/saved/:businessId` | Toggle a signed-in favourite |
| GET | `/api/insights` | Last-seven-day owner metrics |

## Development

`npm run dev` starts Node's watch mode. Set `PORT` to change the listen port and `DB_FILE` to use another SQLite path. There are no third-party runtime dependencies.
