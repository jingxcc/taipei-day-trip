# [台北一日遊 Taipei Day Trip](http://44.219.151.161:3000/)

A Taipei travel attraction website features searching, booking, and payment with TapPay

- Testing Account

  | Email           | Password |
  | --------------- | -------- |
  | `test@test.com` | `test`   |

  - [Pending Payment Demo](http://44.219.151.161:3000/checkout/38) — Sign in with the testing account to view a pending order with payment retries disabled.

- Testing Card Info

  | Expected Result    | Card Number           | Expiration Date | CVV   |
  | ------------------ | --------------------- | --------------- | ----- |
  | Payment successful | `4242-4242-4242-4242` | `12/34`         | `123` |
  | Payment failed     | `4242-4216-0218-4242` | `12/34`         | `123` |

  These cards are for TapPay sandbox testing only. See [TapPay test cards](https://docs.tappaysdk.com/tutorial/zh/reference.html#test-card).

  To test payment retry, submit with the failure card first, then retry with the success card.

## Tech Stack

### Front-end

- HTML
- SCSS
- JavaScript (ES Modules)

### Back-end

- Python
- Flask (Blueprints)
- JWT Authentication (PyJWT)
- Argon2 Password Hashing (argon2-cffi)
- MySQL

### Payment Integration

- TapPay SDK and Payment API (Sandbox)

### Deployment

- AWS EC2
- Elastic IP

## Main Features

- **Member Accounts** — Sign up, sign in, and access personal bookings and orders.

  ![Member account registration and sign-in](./app/static/images/README/member-accounts.gif)

- **Attraction Discovery** — Search attractions by name or MRT station and browse results with infinite scrolling.

  ![Attraction search and browsing](./app/static/images/README/attraction-discovery.gif)

- **Trip Booking** — Select a visit date and time slot, add trips to the cart, and choose a trip for checkout.

  ![Trip booking and cart](./app/static/images/README/trip-booking.gif)

- **Payment** — Pay through TapPay Sandbox and view the payment result.

  ![TapPay sandbox payment](./app/static/images/README/tappay-payment.gif)

- **Order Status & Payment Retry** — View order details and payment status, retry failed payments, and prevent repeat payment attempts while the payment result is pending.

  Failed payment retry:

  ![Retry a failed payment](./app/static/images/README/payment-retry.gif)

  Pending payment protection:

  ![Pending payment status and retry restrictions](./app/static/images/README/payment-pending.gif)

## Data Synchronization

Attraction data was updated using the Taipei Open API.

For the synchronization workflow and mapping rules, see:

- [Data synchronization](./docs/attraction-data-sync.md)
- [Attraction mapping rules](./docs/attraction-mapping-rules.md)

## Project Structure

```text
app/
├── routes/              # Flask API routes
├── static/
│   ├── images/          # Website images and README assets
│   ├── js/              # Page scripts and shared modules
│   └── scss/            # SCSS source and compiled CSS
├── templates/           # HTML templates and shared components
├── app.py               # Flask application and page routes
└── db.py                # MySQL connection pool

data/                    # Attraction datasets, mappings, and comparison reports

database/
├── migrations/          # One-time database migrations
├── tables/              # Table definitions
├── attraction-sync/     # SQL scripts used for attraction data synchronization
│   ├── update_attractions.sql
│   └── insert_attractions.sql
└── taipei_trip.sql      # Database export

docs/                    # Data synchronization, order flow, and migration guides
scripts/                 # Data synchronization and migration scripts

deploy.sh                # EC2 deployment script
dev.sh                   # Local development startup script
requirements.txt         # Python dependencies
```

## EC2 Environment Setup

Configure the EC2 timezone:

```bash
sudo timedatectl set-timezone Asia/Taipei
```

Verify the timezone settings:

```bash
timedatectl
```

Restart MySQL to apply the updated system timezone:

```bash
sudo systemctl restart mysql
```

```sql
SELECT NOW();
SELECT @@system_time_zone;
SELECT @@global.time_zone;
SELECT @@session.time_zone;
```

Expected:

```text
@@system_time_zone = CST
@@global.time_zone = SYSTEM
@@session.time_zone = SYSTEM
```

## Database Schema

<img src="./app/static/images/README/database-schema.svg" alt="database-schema"></img>

## Data Source & Attribution

- Attraction data is provided by the Taipei Open API.
- Attraction images are sourced from the Taipei Open API and placeholder image from Unsplash.

# Contact

- Name: Xiao-Jing Chen 陳筱靜
- Email: vera.xj.chen@gmail.com
