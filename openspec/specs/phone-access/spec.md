# phone-access Specification

## Purpose
Lets the person running pi-outpost connect a phone or another device in one scan, give it an access of its
own that can be removed, and share the server on their private Tailscale network.

## Requirements

### Requirement: PairingCode
The system SHALL issue, to a holder of the shared token, a pairing code that is valid for two minutes and
accepted once. Issuing a code SHALL cancel the previous one. A restart SHALL cancel every code.

#### Scenario: CodePairsADevice
- **GIVEN** a code issued less than two minutes ago
- **WHEN** a device presents it
- **THEN** it receives an access token of its own, different from the shared token
- **AND** that token opens the interface and its files

#### Scenario: CodeWorksOnce
- **GIVEN** a code already used
- **WHEN** a second device presents it
- **THEN** it is refused and receives no token

#### Scenario: CodeExpires
- **WHEN** a code is presented more than two minutes after it was issued
- **THEN** it is refused

#### Scenario: NewCodeCancelsThePrevious
- **GIVEN** a code shown and not yet used
- **WHEN** another code is issued
- **THEN** the first one is refused

#### Scenario: TypedCodeIsForgiving
- **WHEN** a valid code is typed in lower case, without its dash, or with the letter O for zero
- **THEN** it is accepted

### Requirement: PairingAttemptsAreLimited
The system SHALL limit pairing attempts for the server as a whole, whatever address they appear to come
from, and SHALL give the same refusal to an unknown, used or expired code.

#### Scenario: GuessingIsStopped
- **WHEN** more than 20 codes are presented within one minute
- **THEN** further attempts are refused until the minute has passed
- **AND** devices already connected are unaffected

#### Scenario: RefusalsAreAlike
- **WHEN** an unknown, a used and an expired code are presented
- **THEN** the three answers are identical

#### Scenario: ForeignPageCannotPair
- **WHEN** a page from an origin the server does not accept presents a valid code
- **THEN** it is refused and the code remains usable

### Requirement: QrCode
The system SHALL show the pairing code both as a QR code and as text, with the time left. The QR code SHALL
be produced locally and SHALL contain an HTTPS address of the server and the code, never the shared token.

#### Scenario: ScanSignsIn
- **GIVEN** the QR code shown in Settings
- **WHEN** the phone opens the address it contains
- **THEN** the interface opens signed in, without a token screen
- **AND** the code is no longer in the phone's address bar

#### Scenario: ExpiredCodeIsNotLeftOnScreen
- **WHEN** the two minutes pass without a scan
- **THEN** the QR code is no longer shown and a new one is offered

#### Scenario: PanelSaysWhoJoined
- **WHEN** a device pairs while the code is shown
- **THEN** the QR code is replaced by the name of the device that joined

#### Scenario: NoUsableAddress
- **GIVEN** the interface open at a loopback address and no sharing in place
- **WHEN** the user opens Connect a phone
- **THEN** no QR code is shown, and the panel says what is needed to get one

#### Scenario: InterfaceAlreadyOnHttps
- **GIVEN** the interface open at an HTTPS address that is not loopback
- **WHEN** the user asks for a code
- **THEN** the QR code uses that address, with or without Tailscale

### Requirement: DeviceList
The system SHALL list connected devices with a name, when they were added and when last used, and SHALL let
a holder of the shared token remove any of them. Devices SHALL survive a server restart.

#### Scenario: RemovalIsImmediate
- **GIVEN** a phone connected with its own token
- **WHEN** it is removed
- **THEN** its connection closes at once and it shows the token screen
- **AND** its token is refused everywhere, after a restart too

#### Scenario: OthersStayConnected
- **WHEN** one device is removed
- **THEN** other devices and browsers holding the shared token stay connected

#### Scenario: DeviceSurvivesARestart
- **WHEN** the server restarts
- **THEN** a paired phone reconnects without pairing again

#### Scenario: UnusedDeviceIsDropped
- **WHEN** a device has not been used for 90 days
- **THEN** it leaves the list and its token is refused

#### Scenario: UnreadableListIsSaid
- **GIVEN** a device list that cannot be read
- **WHEN** the server starts
- **THEN** it starts, names the file at fault and leaves it untouched
- **AND** the shared token still works and pairing is unavailable

### Requirement: DevicesCannotEnrolDevices
The system SHALL refuse a device's own token for issuing codes, listing or removing other devices, and
changing sharing. A device SHALL be able to remove itself.

#### Scenario: PhoneCannotAddAnother
- **WHEN** a pairing code is requested with a device's token
- **THEN** it is refused, and the phone's Settings do not offer it

#### Scenario: PhoneDisconnectsItself
- **WHEN** the user chooses to disconnect this device on the phone
- **THEN** its access is removed and the token screen appears

#### Scenario: EmbeddedWidgetDoesNotOfferIt
- **WHEN** the interface runs as a widget in another page
- **THEN** Connect a phone is not offered, and a request from that page is refused

### Requirement: DeviceSecretsAreNotStored
The system SHALL keep no device token or pairing code in readable form on the server, and SHALL NOT write
either to its log. The device list SHALL be readable only by the server's user.

#### Scenario: StoredListDoesNotGrantAccess
- **WHEN** the stored device list is read after pairing
- **THEN** it does not contain the device's token

#### Scenario: LogsHoldNoSecret
- **WHEN** a device pairs, is refused or connects
- **THEN** the server's output contains neither the code nor the token

### Requirement: TailscaleReadiness
The system SHALL detect whether Tailscale can share the server, without changing anything, and SHALL name
the first missing step with what to do about it.

#### Scenario: NotInstalled
- **WHEN** no Tailscale is found
- **THEN** the panel says so and links to its installation, and the rest of Settings works

#### Scenario: StoppedOrSignedOut
- **WHEN** Tailscale is installed but stopped or signed out
- **THEN** the panel says which, and offers to check again

#### Scenario: CertificatesOff
- **WHEN** HTTPS certificates are not enabled on the tailnet
- **THEN** the panel says where to enable them, and sharing is not attempted

#### Scenario: LookingChangesNothing
- **WHEN** the panel is opened
- **THEN** Tailscale's configuration is the same before and after

### Requirement: ShareOnTheTailnet
The system SHALL share itself through Tailscale Serve only after the user confirms, having been shown the
address and told that the machine's name becomes public in certificate logs. Sharing SHALL take effect
without a restart or an edit to the configuration file.

#### Scenario: SharingWorksAtOnce
- **GIVEN** Tailscale ready and nothing shared
- **WHEN** the user confirms
- **THEN** the address is served, the interface opens there and its connection is accepted
- **AND** a QR code for that address is shown

#### Scenario: DeclinedLeavesNothing
- **WHEN** the user does not confirm
- **THEN** nothing is served and no new origin is accepted

#### Scenario: CommandFails
- **WHEN** Tailscale refuses, or does not answer in time
- **THEN** the panel shows Tailscale's own message, and sharing is reported as off

#### Scenario: SharingSurvivesARestart
- **GIVEN** sharing turned on
- **WHEN** the server restarts on the same port
- **THEN** the phone reconnects at the same address

### Requirement: RespectExistingServe
The system SHALL NOT replace or remove anything Tailscale already serves for something else, and SHALL NOT
share on an address that Funnel exposes to the internet.

#### Scenario: AddressAlreadyTaken
- **GIVEN** another service already served on the default HTTPS port
- **WHEN** the user shares pi-outpost
- **THEN** another port is used and the other service still answers

#### Scenario: AlreadySharedByHand
- **GIVEN** the user already serves this pi-outpost with Tailscale
- **WHEN** sharing is confirmed
- **THEN** that address is used as it is

#### Scenario: FunnelIsRefused
- **GIVEN** the candidate address is public through Funnel
- **WHEN** the user tries to share there
- **THEN** it is refused and the reason given

### Requirement: StopSharing
The system SHALL let the user stop sharing, removing only the address it shares.

#### Scenario: SharingTurnedOff
- **GIVEN** pi-outpost and another service both served
- **WHEN** the user stops sharing pi-outpost
- **THEN** its address no longer answers and connections made through it close
- **AND** the other service still answers

#### Scenario: PortChangedSince
- **GIVEN** sharing turned on, then the server restarted on another port
- **WHEN** the panel is opened
- **THEN** it says the address no longer reaches this server and offers to repair it

### Requirement: TurnedOffByConfiguration
Connecting a phone SHALL be available by default, and `server.connectPhone: false` SHALL turn it off for
the whole server: the interface offers nothing about it, and the server refuses pairing, managing
devices, sharing, the devices paired before and the address shared before. The shared token SHALL go on
working at the server's other addresses.

#### Scenario: TurnedOffByTheOperator
- **GIVEN** a server with a paired phone and a shared address, restarted with `server.connectPhone: false`
- **WHEN** the phone, the owner and `pi-outpost pair` come back
- **THEN** the phone is refused, the shared address is refused even with the shared token, and no code is given, with the reason said
- **AND** the owner connects locally as before, and Settings has no Connect a phone
