## ADDED Requirements

### Requirement: System shall record cash dividends without altering stock holdings
The system SHALL allow an authenticated user to record a cash dividend received from a stock
account, crediting a required bank or cash account, while leaving the stock account's share
count, average cost price, last price, and balance unchanged.

#### Scenario: Cash dividend credited to a bank account
- **WHEN** an authenticated user submits a cash dividend with a stock account, a positive amount, a receiving bank or cash account, and an occurrence date
- **THEN** the system creates an INCOME transaction whose account is the receiving account and whose amount equals the submitted amount
- **AND** increases the receiving account balance by that amount
- **AND** sets the transaction's source stock account to the submitted stock account
- **AND** leaves the stock account's shares held, average cost price, last price, and balance unchanged

#### Scenario: Cash dividend requires a receiving account
- **WHEN** an authenticated user submits a cash dividend without a receiving account, or with a receiving account that is not of type BANK or CASH
- **THEN** the system rejects the request with HTTP 400
- **AND** creates no transaction
- **AND** changes no account balance

#### Scenario: Cash dividend amount must be positive
- **WHEN** an authenticated user submits a cash dividend with an amount of zero or a negative amount
- **THEN** the system rejects the request with HTTP 400
- **AND** creates no transaction
- **AND** changes no account balance

#### Scenario: Cash dividend must reference a stock account owned by the user
- **WHEN** an authenticated user submits a cash dividend whose stock account does not exist, is not of type STOCK, or belongs to another user
- **THEN** the system rejects the request with HTTP 400
- **AND** creates no transaction

### Requirement: System shall record stock dividends at zero cost without destroying market value
The system SHALL allow an authenticated user to record a stock dividend that increases the share
count at zero acquisition cost, diluting the average cost price, while preserving the account's
last known market price and recomputing the balance from that preserved price.

#### Scenario: Stock dividend dilutes average cost
- **WHEN** an authenticated user submits a stock dividend of a positive share count for a stock account holding shares at a positive average cost price
- **THEN** the system increases the account's shares held by the submitted share count
- **AND** keeps the account's total cost unchanged so that the new average cost price equals the previous total cost divided by the new share count
- **AND** creates an audit transaction with an amount of zero
- **AND** changes no bank or cash account balance

#### Scenario: Stock dividend preserves last price and recomputes balance
- **WHEN** a stock dividend is recorded for an account with an existing last price
- **THEN** the system leaves the account's last price and last price timestamp unchanged
- **AND** sets the account balance to the new shares held multiplied by that preserved last price
- **AND** does not set the account balance to zero

#### Scenario: Stock dividend share count must be positive
- **WHEN** an authenticated user submits a stock dividend with a share count of zero or a negative share count
- **THEN** the system rejects the request with HTTP 400
- **AND** leaves the account's shares held and average cost price unchanged

#### Scenario: Stock dividend on an account with no prior last price
- **WHEN** a stock dividend is recorded for a stock account whose last price is zero or unset
- **THEN** the system increases shares held and dilutes the average cost price as specified
- **AND** leaves the balance at zero without reporting an error
- **AND** allows a subsequent price refresh to populate the balance from the fetched market price

### Requirement: Dividend attribution shall not affect any balance computation
The system SHALL persist the link between a cash dividend and its source stock account in a
dedicated field that is excluded from every balance, running-balance, and net-asset computation.

#### Scenario: Source stock account link is excluded from balance formulas
- **WHEN** an INCOME transaction carries a source stock account
- **THEN** the system excludes that link from the stock account's balance
- **AND** excludes it from the stock account's running balance
- **AND** excludes it from monthly net asset aggregation
- **AND** applies the credited amount only to the receiving account named by the transaction's own account

#### Scenario: Dividends appear in the stock account transaction history
- **WHEN** an authenticated user views the transaction history of a stock account that has recorded dividends
- **THEN** the system includes transactions whose source stock account is that account
- **AND** displays each dividend with a running balance contribution of zero for that stock account

#### Scenario: Existing transactions are unaffected by the new field
- **WHEN** the source stock account field is introduced
- **THEN** all pre-existing transactions have no source stock account
- **AND** every pre-existing account balance is unchanged

### Requirement: Dividend recording shall be atomic
The system SHALL apply all account and transaction writes for a single dividend within one
database transaction.

#### Scenario: Partial failure rolls back completely
- **WHEN** any write during dividend recording fails
- **THEN** the system rolls back the share count change, the average cost change, the balance change, and the transaction insert together
- **AND** returns an error without leaving a transaction whose amount is not reflected in an account balance

### Requirement: Buy endpoint shall continue to reject non-positive prices
The system SHALL keep requiring a price per share greater than zero on the stock buy endpoint,
so that dividends are recorded through the dividend endpoint rather than through zero-priced buys.

#### Scenario: Zero-priced buy is still rejected
- **WHEN** an authenticated user submits a stock buy with a price per share of zero
- **THEN** the system rejects the request with HTTP 400
- **AND** does not change the account's shares held, average cost price, last price, or balance

### Requirement: App shall provide a dividend action on the stock account screen
The system SHALL present a dividend action on the stock account detail screen that submits to the
dividend endpoint and adapts its input fields to the selected dividend type.

#### Scenario: Cash dividend form
- **WHEN** a user opens the dividend action and selects the cash dividend type
- **THEN** the app shows an amount field and an optional receiving account selector
- **AND** hides the share count field
- **AND** enables submission only when the amount is greater than zero

#### Scenario: Stock dividend form
- **WHEN** a user opens the dividend action and selects the stock dividend type
- **THEN** the app shows a share count field
- **AND** hides the amount field and the receiving account selector
- **AND** enables submission only when the share count is greater than zero

#### Scenario: Recorded dividend is reflected in the app
- **WHEN** a dividend submission succeeds
- **THEN** the app refreshes the stock account detail
- **AND** shows the updated shares held and average cost price for a stock dividend
- **AND** shows the updated receiving account balance for a cash dividend credited to an account
