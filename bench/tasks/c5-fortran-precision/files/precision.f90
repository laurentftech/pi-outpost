module precision
  implicit none
  private
  public :: dp
  !> Le genre de tous les réels du projet.
  integer, parameter :: dp = selected_real_kind(6, 30)
end module precision
