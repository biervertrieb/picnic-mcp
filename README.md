# Picnic MCP Server

MCP server for the [Picnic](https://picnic.app) online supermarket API.

## Quick Start

### 1. Get your auth key

```bash
npm run get-auth-key
```

Enter your email and password when prompted. If you have 2FA enabled, enter the code sent to your phone.

Copy the auth key output.

### 2. Configure

```bash
cp .env.example .env
# Edit .env and paste your auth key:
PICNIC_AUTH_KEY=<your-key-here>
```

### 3. Run

```bash
npm run dev    # development mode
npm start      # production mode (after npm run build)
```

## Tools

| Tool | Description |
|------|-------------|
| `search_products` | Search products by keyword |
| `get_product_details` | Get full product details |
| `get_cart` | View cart contents |
| `add_to_cart` | Add item to cart |
| `remove_from_cart` | Remove item from cart |
| `clear_cart` | Empty the cart |
| `get_delivery_slots` | List delivery time slots |
| `set_delivery_slot` | Select a delivery slot |
| `place_order` | Confirm and place order |

## Configuration

| Variable | Required | Description |
|----------|----------|-------------|
| `PICNIC_AUTH_KEY` | Yes | Auth key from login (expires after some time) |
| `PICNIC_EMAIL` | No | Email for auth script |
| `PICNIC_PASSWORD` | No | Password for auth script |
| `PICNIC_COUNTRY_CODE` | No | Country code: NL, DE, or FR (default: NL) |
| `PICNIC_API_VERSION` | No | API version (default: 15) |

## Note

The auth key expires after some time. Run `npm run get-auth-key` again to refresh it when needed.
