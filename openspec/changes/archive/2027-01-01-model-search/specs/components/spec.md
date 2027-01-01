## ADDED Requirements

### Requirement: TheModelListIsSearched

The composer SHALL show the current model and, when it is activated, a list of the available models grouped by provider, with a search field. The list SHALL hold the models whose provider, id or name contain every word of the search, in any order and case. The list SHALL stay within the conversation's column. While the agent works the model SHALL NOT be changed.

#### Scenario: SearchFindsAWordAnywhere
- **GIVEN** models whose id ends in `:free` or whose name contains "free"
- **WHEN** the user types `FREE`
- **THEN** the list holds those models only, and says how many of how many

#### Scenario: EveryWordMustMatch
- **GIVEN** the open list
- **WHEN** the user types several words
- **THEN** only the models containing all of them are listed, whatever their order, and when there is none the list says so

#### Scenario: KeyboardChoosesAModel
- **GIVEN** the list opened on a computer
- **WHEN** the user types, moves with the arrows and presses Enter
- **THEN** the active model is chosen, the list closes and the focus is back on the model's name

#### Scenario: ClosingKeepsTheModel
- **GIVEN** the open list
- **WHEN** the user presses Escape, clicks elsewhere, or chooses the model already in use
- **THEN** the list closes and no change of model is requested

#### Scenario: ATurnClosesTheList
- **GIVEN** the open list
- **WHEN** a turn starts
- **THEN** the list closes, and does not come back when the turn ends

#### Scenario: TheListFitsAPhone
- **GIVEN** a phone's screen
- **WHEN** the user opens the list
- **THEN** it fits within the screen, and the search field does not take the focus by itself

### Requirement: FavoriteModels

The user SHALL be able to mark a model as a favorite and to remove the mark, with the pointer and with the keyboard, without choosing the model. The favorites SHALL be the first group of the list, each model listed once. They SHALL be kept in the browser. A mark changed in the open list SHALL move its row at once, and a double click SHALL change one mark only.

#### Scenario: FavoritesComeFirst
- **GIVEN** the open list
- **WHEN** the user marks a model
- **THEN** it is at once in the Favorites group, first in the list, and in no other group
- **AND** it still is when the list is opened again, after a reload included

#### Scenario: AFavoriteIsRemoved
- **GIVEN** a single favorite
- **WHEN** the user clicks its star
- **THEN** the model is at once back with its provider and there is no Favorites group

#### Scenario: ADoubleClickMarksOneModel
- **GIVEN** the open list
- **WHEN** the user double-clicks a star, whose row leaves at the first click
- **THEN** the model that took its place is not marked

#### Scenario: FavoritesFromTheKeyboard
- **GIVEN** the open list
- **WHEN** the user presses Alt+Enter
- **THEN** the active model is marked, the list stays open and the current model does not change

#### Scenario: AnUnavailableFavoriteIsKept
- **GIVEN** a favorite that the server does not offer now
- **WHEN** the user marks another model
- **THEN** the unavailable one is not listed, and is still a favorite
