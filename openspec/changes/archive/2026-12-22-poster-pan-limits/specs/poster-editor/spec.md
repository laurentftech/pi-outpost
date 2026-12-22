# poster-editor

## MODIFIED Requirements

### Requirement: ThePageStaysInView

Scrolling or zooming the editor SHALL never leave the page out of view. A page smaller than the visible area SHALL stay wholly inside it; a larger page SHALL never uncover more than a small margin beyond its edges. This SHALL hold for every gesture: scrolling, dragging the page by the hand with the space bar held, and zooming by a pinch or by the wheel with Ctrl or ⌘. The zoom SHALL stay between 10 % and 400 %.

#### Scenario: AFittedPageCannotBeScrolledAway
- **GIVEN** the page fitted to the view
- **WHEN** the person scrolls far in each of the four directions
- **THEN** the whole page stays inside the visible area

#### Scenario: AZoomedPageKeepsTheViewFilled
- **GIVEN** the page zoomed in beyond the view
- **WHEN** the person scrolls far in each of the four directions
- **THEN** no edge of the page comes more than the margin inside the visible area, so no empty desk fills the view

#### Scenario: ThePageDraggedByTheHandStays
- **WHEN** the person holds the space bar and drags the page far in each direction, fitted or zoomed in
- **THEN** a page smaller than the view stays wholly inside it, and a larger one leaves no more than the margin empty

#### Scenario: APinchKeepsThePage
- **WHEN** the person zooms far out, then far in, with the wheel and Ctrl held
- **THEN** one notch zooms by one step, the zoom stops at 10 % and at 400 %, and the page stays in view
